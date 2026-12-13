import {
  type EntityKind,
  folderFor,
  parseEntityFile,
} from "../entity/entityFile.ts";
import { strictHeaderId } from "./recover.ts";

interface PartyFile {
  readonly path: string;
  readonly text: string;
}

const ORDER: readonly EntityKind[] = ["character", "npc", "place", "thing"];
const FOLDERS = new Set(ORDER.map(folderFor));

interface Seen<F> {
  readonly file: F;
  readonly id: string;
  readonly readable: {
    readonly kind: EntityKind;
    readonly at: string | null;
  } | null;
}

const seen = <F extends PartyFile>(file: F): Seen<F> | null => {
  const [folder = "", name = ""] = file.path.split("/");
  if (!FOLDERS.has(folder) || !name.endsWith(".md")) return null;
  const stem = name.slice(0, -".md".length);
  try {
    const { header } = parseEntityFile(file.text);
    if (!header) return null;
    return {
      file,
      id: header.id,
      readable: { kind: header.kind, at: header.at ?? null },
    };
  } catch {
    return { file, id: strictHeaderId(file.text) ?? stem, readable: null };
  }
};

const rank = (path: string) =>
  ORDER.findIndex((k) => path.startsWith(`${folderFor(k)}/`));

/**
 * The entity files a party view of check may know. Files that share an id are one entity to the
 * party, and one of them is its file: the one at `<folder of the kind>/<id>.md`, the kind being
 * the one a party member (character) or the place a party character stands at tells, else the
 * one that reads when only one does, else the first such path in the order characters, npcs,
 * places, things (never the order of file names). Every other file with that id, readable or
 * not, in whatever folder, is GM-only here: `dropped`. Files that share no id stay in `kept`.
 */
export function splitPartyFiles<F extends PartyFile>(
  files: readonly F[],
  party: readonly string[],
): { kept: F[]; dropped: F[] } {
  const groups = new Map<string, Seen<F>[]>();
  for (const f of files) {
    const s = seen(f);
    if (s === null) continue;
    const g = groups.get(s.id);
    if (g) g.push(s);
    else groups.set(s.id, [s]);
  }
  const keeper = (
    id: string,
    g: readonly Seen<F>[],
    hint: EntityKind | null,
  ) => {
    const at = (kind: EntityKind) =>
      g.find(
        (s) =>
          s.file.path === `${folderFor(kind)}/${id}.md` &&
          (hint !== null || s.readable === null || s.readable.kind === kind),
      );
    const readable = g.filter((s) => s.readable !== null);
    const found =
      hint !== null
        ? at(hint)
        : readable.length === 1
          ? readable[0]
          : ORDER.map(at).find((s) => s !== undefined);
    return (
      found ??
      [...g].sort(
        (a, b) =>
          rank(a.file.path) - rank(b.file.path) ||
          (a.file.path < b.file.path ? -1 : 1),
      )[0]
    );
  };
  const dropped = new Set<F>();
  const standing = new Set<string>();
  const decide = (id: string, hint: EntityKind | null) => {
    const g = groups.get(id);
    if (g === undefined) return undefined;
    const k = g.length > 1 ? keeper(id, g, hint) : g[0];
    for (const s of g) if (s !== k) dropped.add(s.file);
    groups.delete(id);
    return k;
  };
  for (const id of party) {
    const at = decide(id, "character")?.readable?.at;
    if (at) standing.add(at);
  }
  for (const id of standing) decide(id, "place");
  for (const id of [...groups.keys()]) decide(id, null);
  return {
    kept: files.filter((f) => !dropped.has(f)),
    dropped: files.filter((f) => dropped.has(f)),
  };
}
