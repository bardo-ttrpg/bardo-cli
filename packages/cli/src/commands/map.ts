import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import {
  mapSvg,
  mapText,
  mapView,
  redactStrings,
  refuse,
  validatePath,
} from "@bardo/core";
import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { fromRefusal } from "../errors.ts";

import { erased, type Success } from "../output.ts";

import {
  asFlag,
  gmFlag,
  gmMark,
  open,
  requireModule,
  run,
  viewSpec,
} from "./shared.ts";
import { viewMap } from "./worldLines.ts";

/**
 * Where --svg may write: a .svg file inside the campaign folder, never in .bardo/, never through
 * a symbolic link (the file or a folder on the way: each is resolved and must stay inside), never
 * over a folder or a file that is not an SVG (review m14 P3-3, P3-4). The target, or the refusal.
 */
const svgTarget = (root: string, path: string) => {
  const no = (why: string) => ({
    refusal: refuse("NOT_SVG", `“${path}” ${why}`),
  });
  const realRoot = realpathSync(root);
  const full = resolve(root, path);
  const rel = relative(root, full).split(sep).join("/");
  if (
    rel === "" ||
    rel.startsWith("..") ||
    isAbsolute(rel) ||
    rel.split("/")[0]?.toLowerCase() === ".bardo" ||
    !full.toLowerCase().endsWith(".svg")
  )
    return no("is not a .svg file inside the campaign folder.");
  try {
    validatePath(rel, "directory");
  } catch {
    return no(
      "is a name some systems read as another file (a dot or space at the end of a name, or a device name such as CON): choose another.",
    );
  }
  // the deepest folder on the way that exists must resolve inside the campaign
  let dir = dirname(full);
  while (!existsSync(dir)) dir = dirname(dir);
  const real = realpathSync(dir);
  if (real !== realRoot && !real.startsWith(`${realRoot}${sep}`))
    return no("leads out of the campaign folder through a link.");
  if (existsSync(full) || isLink(full)) {
    const st = lstatSync(full);
    if (st.isSymbolicLink())
      return no("is a link: Bardo writes the picture only to a plain file.");
    if (st.isDirectory()) return no("is a folder, not a .svg file.");
    const head = readFileSync(full, "utf8").trimStart().slice(0, 200);
    if (!/^(<\?xml[^>]*>\s*)?<svg[\s>]/.test(head))
      return no("exists and is not an SVG: Bardo will not write over it.");
  }
  return { full, rel };
};

const isLink = (path: string) => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

export const map = Command.make(
  "map",
  {
    as: asFlag,
    gm: gmFlag,
    svg: Flag.String("svg").pipe(
      Flag.withDescription(
        "Also write the map as an SVG picture to this .svg file inside the campaign folder (it records nothing)",
      ),
      Flag.optional,
    ),
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const spec = yield* viewSpec(input);
        const store = yield* open;
        yield* requireModule(store, "exploration");
        const st = yield* store.state;
        const { lens, config, map: seen } = yield* viewMap(store, spec);
        const view = redactStrings(
          lens,
          mapView(seen, lens.view, lens, lens.viewers[0]),
        );
        const svg = Option.getOrNull(input.svg);
        let written: string | null = null;
        if (svg !== null) {
          const t = svgTarget(store.root, svg);
          if ("refusal" in t && t.refusal) return yield* fromRefusal(t.refusal);
          if ("full" in t && t.full) {
            mkdirSync(dirname(t.full), { recursive: true });
            writeFileSync(
              t.full,
              mapSvg(view, config.world?.seed ?? config.name),
            );
            written = t.rel;
          }
        }
        const data = {
          ...view,
          ...(written === null ? {} : { mapSvg: written }),
        };
        return {
          command: "map",
          revision: st.revision,
          warnings: [],
          ...erased(data, (d) =>
            gmMark(
              lens.view,
              `${mapText(d)}${d.mapSvg ? `\nWrote the map as a picture: ${d.mapSvg}` : ""}`,
            ),
          ),
        } satisfies Success;
      }),
      { gm: input.gm },
    ),
).pipe(
  Command.withDescription(
    "The map of what the view knows: places, ways and times; --svg writes it as a picture (exploration module)",
  ),
);
