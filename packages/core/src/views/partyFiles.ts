import {
  ENTITY_FOLDERS,
  type EntityKind,
  folderFor,
  parseEntityFile,
} from "../entity/entityFile.ts";
import { strictHeaderId } from "./recover.ts";

interface PartyFile {
  readonly path: string;
  readonly text: string;
}

const ORDER: readonly EntityKind[] = [
  "character",
  "npc",
  "place",
  "thing",
  "faction",
];
const FOLDERS: ReadonlySet<string> = new Set(ENTITY_FOLDERS);

interface Seen<F> {
  readonly file: F;
  readonly id: string;
  readonly readable: {
    readonly kind: EntityKind;
    readonly at: string | null;
  } | null;
}

const seen = <F extends PartyFile>(file: F): Seen<F> | null => {
  const named = /^([^/]+)\/([^/]+)\.md$/.exec(file.path);
  const folder = named?.[1];
  const stem = named?.[2];
  if (folder === undefined || stem === undefined || !FOLDERS.has(folder))
    return null;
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
 * party, and one of them is its file: always the one at `<folder of the kind>/<id>.md`, the kind
 * being the one a party member (character) or the place a party character stands at tells, else
 * the kind of the only file that reads, else the first such path in the order characters, npcs,
 * places, things, factions (never the order of file names). Every other file with that id, readable or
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
    const canonical = (kind: EntityKind) =>
      g.find((s) => s.file.path === `${folderFor(kind)}/${id}.md`);
    const kinds = g.flatMap((s) => (s.readable ? [s.readable.kind] : []));
    const kind = hint || (kinds.length === 1 ? kinds[0] : undefined);
    const found =
      (kind ? canonical(kind) : undefined) ??
      ORDER.map((k) =>
        g.find(
          (s) =>
            s.file.path === `${folderFor(k)}/${id}.md` &&
            (s.readable === null || s.readable.kind === k),
        ),
      ).find((s) => s !== undefined);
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
  const standing = new Set<string | null | undefined>();
  const decide = (id: string | null | undefined, hint: EntityKind | null) => {
    if (typeof id !== "string") return undefined;
    const g = groups.get(id);
    if (g === undefined) return undefined;
    const k = keeper(id, g, hint);
    for (const s of g) if (s !== k) dropped.add(s.file);
    groups.delete(id);
    return k;
  };
  for (const id of party) {
    // a character that stands nowhere adds undefined, which names no group
    standing.add(decide(id, "character")?.readable?.at);
  }
  for (const id of standing) decide(id, "place");
  for (const id of [...groups.keys()]) decide(id, null);
  return {
    kept: files.filter((f) => !dropped.has(f)),
    dropped: files.filter((f) => dropped.has(f)),
  };
}
