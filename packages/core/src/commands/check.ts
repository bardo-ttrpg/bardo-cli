import {
  type CampaignConfig,
  combatChoice,
  parseConfig,
} from "../campaign/config.ts";
import { tableFileIssue } from "../campaign/fileKinds.ts";
import {
  AGENT_FILE_STEMS_TEXT,
  isAgentFileName,
  isValidId,
} from "../campaign/path.ts";
import {
  directFileIn,
  ENTITY_FOLDERS,
  EntityFileError,
  type EntityKind,
  folderFor,
  kindForFolder,
  MAX_ENTITIES,
  mayBeUnread,
  parseEntityFile,
  SHARED_FOLDER,
  type Unread,
} from "../entity/entityFile.ts";
import { MAX_NESTING, usedOf } from "../entity/inventory.ts";
import { type Refusal, refuse } from "../errors.ts";
import { isMember } from "../guards.ts";
import type { Sha256 } from "../hash.ts";
import {
  type Claim,
  knowledgePartOf,
  knowledgePath,
  parseKnowledge,
} from "../knowledge/knowledge.ts";
import { decidesFollowing } from "../languages/speakers.ts";
import {
  bardoWritten,
  type DiceLine,
  type EventLine,
  expectedHashes,
  labelledRepeatsOf,
  type ParsedLog,
  type Reroll,
  rerollBetween,
  rerollsOf,
  voidedRolls,
} from "../log/events.ts";
import { isModuleOn, unknownModules } from "../modules/enabled.ts";
import { NEWLY_RESERVED } from "../modules/modules.ts";
import { type Plan, plan } from "../plan.ts";
import { seenRerolls } from "../playerView/rerolls.ts";
import { parseActivity } from "../rules/activity.ts";
import {
  isDraftRule,
  parseAdvancement,
  parseCreation,
  ruleKindOf,
} from "../rules/growth.ts";
import { parseRuleFile, ruleApproval } from "../rules/rule.ts";
import { parseSupplies } from "../rules/supplies.ts";
import { gmOnlyLines } from "../secrets.ts";
import type { SeenEvent } from "../sight/sight.ts";
import type { ProgressClock } from "../story/clocks.ts";
import { parseQuests, QUESTS_PATH } from "../story/quests.ts";
import { parsePlaySession, playSessionPath } from "../story/sessions.ts";
import { parseSessionZero, SESSION_ZERO_PATH } from "../story/sessionZero.ts";
import {
  cluePath,
  GM_STORY,
  parseClue,
  parseThread,
  threadPath,
} from "../story/threads.ts";
import {
  countLimitedWarning,
  gmLoggedTables,
  MAX_TABLE_COUNT,
  tableCountLimit,
} from "../tables/rolling.ts";
import {
  crossTableIssues,
  GM_TABLE,
  isGmTableText,
  MAX_TABLE_ROLLS,
  parseTableFile,
  type Table,
  tableIssueText,
  tablePath,
} from "../tables/table.ts";
import { escapeRe } from "../text.ts";
import { CALENDAR_PATH } from "../time/calendarFile.ts";
import {
  hasJoinedWord,
  hasWord,
  idRevealsName,
  NAME_CLASH_TEXT,
  nameClashes,
  nameInShownAs,
  secretFit,
  secretToken,
  shownAsHoldsOtherName,
} from "../views/lens.ts";
import { ATLAS_PATH, realmIds } from "../world/atlas.ts";
import { validateHistory } from "../world/history.ts";
import { silentForms } from "../world/naming.ts";
import { goodsLacking, PACK_PATH, packIssueText } from "../world/pack.ts";
import { readWorld } from "../world/reader.ts";
import { routineOf } from "../world/routineText.ts";
import { structureOf } from "../world/structure.ts";
import {
  GEOGRAPHY_PATH,
  HISTORY_PATH,
  MARKETS_PATH,
} from "../world/worldFiles.ts";
import type { CommitContext, Entity } from "../world.ts";
import {
  questionWorstRolls,
  TWIST_TABLES,
  twistTooManyRolls,
} from "./oracle.ts";
import { recordedApprovals } from "./rules.ts";
import { calendarProblem, growthProblem } from "./rulesPut.ts";
import { secretCollisions } from "./secretCollides.ts";
import { crossIssueText } from "./table.ts";

const NEWLY_RESERVED_SET: ReadonlySet<string> = new Set(NEWLY_RESERVED);

export interface Issue {
  readonly code: string;
  readonly message: string;
  readonly path?: string;
}

export interface CheckInput {
  readonly configText: string | null;
  readonly files: readonly {
    readonly path: string;
    readonly text: string;
    readonly hash: Sha256;
  }[];
  readonly events: ParsedLog<EventLine>;
  readonly dice: ParsedLog<DiceLine>;
  readonly packText?: string | null;
  /** The GM's report: a player's leaves GM-only rolls out of its warnings. */
  readonly gm?: boolean;
  /**
   * Tracked files, and folders (ending in /), that are there but could not be read (a link out, a
   * pipe): the caller reports each; nothing else here should, for them or for what the log says
   * a refused folder holds.
   */
  readonly refused?: readonly string[];
  /**
   * A player's report, from the party's sight log (ADR 0007): its re-rolls are those the party
   * reads (playerView/rerolls.ts seenRerolls), `read` naming and redacting what the log holds as
   * the party's view does. Without it, a player's report flags none.
   */
  /**
   * A player's report: the ids of the entities the party knows. A file may name any other id (a
   * place, a container, a holder): the party cannot tell whether it is absent, unread or hidden,
   * so such a reference is never an error there, and no hidden header decides anything.
   */
  readonly partyKnown?: ReadonlySet<string>;
  /** The campaign's progress clocks (state.json), for the GM's report. */
  readonly clocks?: readonly ProgressClock[];
  readonly seen?: {
    readonly log: readonly SeenEvent[];
    readonly read: (text: string) => string;
  };
}

export interface CheckReport {
  readonly errors: readonly Issue[];
  readonly warnings: readonly Issue[];
  readonly counts: Readonly<Record<string, number>>;
  readonly handEdits: readonly {
    readonly path: string;
    readonly hash: Sha256 | null;
  }[];
  /** The paths of the GM-only tables, which a party view names only as GM_TABLE. */
  readonly gmTablePaths: readonly string[];
}

export const TRACKED_FOLDERS = [
  "characters",
  "npcs",
  "places",
  "things",
  "factions",
  "knowledge",
  "sessions",
  "rules",
  "rules/world",
  "story",
  "story/threads",
  "story/clues",
  "story/sessions",
  "tables",
] as const;

/** Files whose content is game state, so a change Bardo did not make is a hand edit. */
export const isTrackedPath = (path: string) =>
  path === "bardo.json" || directFileIn(path, TRACKED_FOLDERS);

const at = (text: string, re: RegExp) => {
  const i = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .findIndex((l) => re.test(l));
  return i < 0 ? "" : ` (line ${i + 1})`;
};
const exitLine = (to: string) => {
  const t = escapeRe(to);
  return new RegExp(`^(?: {2}- ${t}(?::|\\s|$)|exits:.*[[, ]${t}[\\],])`);
};
function proseLine(
  e: Entity & { readonly text?: string },
  matches: (line: string) => boolean,
): number {
  const full = (e.text ?? "").replace(/\r\n/g, "\n").split("\n");
  const bodyLines = e.body.replace(/\r\n/g, "\n").split("\n");
  const offset = Math.max(0, full.length - bodyLines.length);
  const gm = gmOnlyLines(bodyLines.join("\n"));
  const i = bodyLines.findIndex((l, n) => !gm[n] && matches(l));
  return i < 0 ? 0 : offset + i + 1;
}

const partyQuests = (files: CheckInput["files"]) => {
  const q = parseQuests(files.find((f) => f.path === QUESTS_PATH)?.text ?? "");
  return q.ok ? q.quests : [];
};
const partyThreads = (files: CheckInput["files"]) =>
  files.flatMap((f) => {
    if (!/^story\/threads\/[^/]+\.md$/.test(f.path)) return [];
    const t = parseThread(f.text);
    return t.ok ? [t.value] : [];
  });

/** Whether `path` is one of check's refused paths (CheckInput.refused), or lies in a refused folder. */
export const isRefusedPath = (refused: readonly string[], path: string) =>
  refused.some((r) => r === path || (r.endsWith("/") && path.startsWith(r)));

/** How the party's report names a file it could not read whose name it may not give: by kind. */
const UNREAD_KINDS: readonly (readonly [RegExp, string, string])[] = [
  [/^tables\//, "a table", "A table's file"],
  [/^story\/(?:threads|clues)\//, "a story file", "A story file"],
  [
    new RegExp(`^(?:${ENTITY_FOLDERS.join("|")})/`),
    "an entity file",
    "An entity file",
  ],
  [/^knowledge\//, "a knowledge file", "A knowledge file"],
];

/**
 * How a party view names a tracked file that could not be read (a link out, a pipe, a file it
 * may not open), from the store's refusal `message` about it: null when its path may be shown.
 * Whether a table, thread or clue is GM-only, and the name an entity hides (shown_as, a GM-only
 * faction), may be in that file alone, and the lens cannot hide what it cannot read: a party
 * view names no such file, nor a knowledge file (its name is its holder's id), only its kind
 * (`kind`, "a table"), with the reason when it does not name the file (its id) either. The GM's
 * view names it.
 */
export function unreadShown(
  path: string,
  message: string,
): { readonly kind: string; readonly message: string } | null {
  const kind = UNREAD_KINDS.find(([re]) => re.test(path));
  // a folder's name (tables/) is no secret
  if (kind === undefined || !path.endsWith(".md")) return null;
  const rest = message.startsWith(`${path} `)
    ? message.slice(path.length)
    : null;
  const id = path.slice(path.lastIndexOf("/") + 1, -".md".length);
  return {
    kind: kind[1],
    message:
      rest !== null && !rest.toLowerCase().includes(id.toLowerCase())
        ? `${kind[2]}${rest} bardo check --gm names it.`
        : `${kind[2]} cannot be read: bardo check --gm names it and says why.`,
  };
}

/** One of the party's errors for a tracked file check could not read, as unreadShown names it. */
export function refusedShown(i: Issue): Issue {
  const shown = i.path === undefined ? null : unreadShown(i.path, i.message);
  return shown === null
    ? i
    : { ...i, message: shown.message, path: shown.kind };
}

/**
 * The entities check could not read, from its refused paths (CheckInput.refused): a refused
 * file's id and kind, and of a refused folder its kind and the files the log says it holds.
 */
export function unreadOf(
  refused: readonly string[],
  events: readonly EventLine[],
): { ids: Map<string, EntityKind>; folders: Set<EntityKind> } {
  const ids = new Map<string, EntityKind>();
  const folders = new Set<EntityKind>();
  const logged = [...expectedHashes(events)].flatMap(([p, want]) =>
    want !== null && isRefusedPath(refused, p) ? [p] : [],
  );
  for (const path of [...refused, ...logged]) {
    const [folder = ""] = path.split("/");
    const kind = kindForFolder(folder);
    if (kind === undefined) continue;
    if (path === `${folder}/`) folders.add(kind);
    else if (path.endsWith(".md"))
      ids.set(path.slice(folder.length + 1, -".md".length), kind);
  }
  return { ids, folders };
}

export function checkCampaign(input: CheckInput): CheckReport {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const err = (code: string, message: string, path?: string) =>
    errors.push({ code, message, ...(path ? { path } : {}) });
  const warn = (code: string, message: string, path?: string) =>
    warnings.push({ code, message, ...(path ? { path } : {}) });

  let config: CampaignConfig | null = null;
  if (input.configText === null)
    err("BAD_CAMPAIGN", "bardo.json is missing.", "bardo.json");
  else {
    const c = parseConfig(input.configText);
    if (c.ok) config = c.config;
    else
      err(
        c.newer ? "CAMPAIGN_TOO_NEW" : "BAD_CAMPAIGN",
        c.message,
        "bardo.json",
      );
  }

  // the languages module's words grow from a seed bardo.json froze when it came on; a campaign
  // that names the module by hand has none, and its words change if the world is seeded later
  if (
    config !== null &&
    isModuleOn(config, "languages") &&
    typeof (config.languages as { seed?: unknown } | undefined)?.seed !==
      "string"
  )
    warn(
      "LANGUAGE_SEED_UNFROZEN",
      "The languages module is on but bardo.json holds no languages.seed, so the lexicons follow the world seed and change if the world is seeded later. Switch the module off and on again (bardo module off languages, then on) to freeze the seed it has now.",
      "bardo.json",
    );
  const { files } = input;
  for (const f of files)
    if (isAgentFileName(f.path.slice(f.path.lastIndexOf("/") + 1)))
      warn(
        "AGENT_FILE_NAME",
        `A coding agent loads a file named ${AGENT_FILE_STEMS_TEXT} as instructions, and this one holds game text. Bardo reads it but will not write it. Rename the file and its id (for example to claude-2, and fix every at: and exit that names it), then run bardo check again.`,
        f.path,
      );

  const entities = new Map<string, Entity>();
  /** The kind of each entity file that does not parse, by its file name: its BAD_FILE is the one report of it. */
  const unread = new Map<string, EntityKind>();
  const texts = new Map<string, string>();
  const text = (e: Entity) => texts.get(e.header.id) ?? "";
  // factions/ last: the other folders keep an id a file there shares (SHARED_FOLDER)
  const shared = (path: string) => path.startsWith(`${SHARED_FOLDER}/`);
  const ordered = [...files].sort(
    (a, b) => Number(shared(a.path)) - Number(shared(b.path)),
  );
  for (const f of ordered) {
    const [folder = ""] = f.path.split("/");
    const kind = kindForFolder(folder);
    if (!kind) continue;
    try {
      const { header, body } = parseEntityFile(f.text);
      if (!header) {
        warn(
          "NOT_AN_ENTITY",
          folder === "factions"
            ? "This file has no bardo: header, so Bardo ignores it. factions/ is where the factions module keeps its factions: move it elsewhere."
            : "This file has no bardo: header, so Bardo ignores it.",
          f.path,
        );
        continue;
      }
      // a campaign from before the factions module may hold a factions/ folder of its own, which
      // Bardo never read: a file of another kind there is skipped, with a notice
      if (header.kind !== kind && folder === SHARED_FOLDER) {
        warn(
          "FACTIONS_FOLDER",
          `factions/ is where the factions module keeps its factions, and this is ${header.kind === "npc" ? "an NPC" : `a ${header.kind}`}, so Bardo skips it: move it to ${folderFor(header.kind)}/ to use it.`,
          f.path,
        );
        continue;
      }
      if (header.kind !== kind)
        err(
          "WRONG_FOLDER",
          `A ${header.kind} belongs in ${folderFor(header.kind)}/.`,
          f.path,
        );
      if (!isValidId(header.id))
        err("BAD_ID", `The id is not valid${at(f.text, /^id:/)}.`, f.path);
      if (f.path !== `${folder}/${header.id}.md`)
        warn(
          "ID_MISMATCH",
          `The file name does not match its id${at(f.text, /^id:/)}.`,
          f.path,
        );
      const dup = entities.get(header.id);
      if (dup && folder === SHARED_FOLDER)
        warn(
          "FACTIONS_FOLDER",
          `Its id is also used by ${dup.path}, so Bardo skips this file: give it another id.`,
          f.path,
        );
      else if (dup)
        err("DUPLICATE_ID", `Its id is also used by ${dup.path}.`, f.path);
      else {
        entities.set(header.id, { path: f.path, header, body });
        texts.set(header.id, f.text);
      }
    } catch (e) {
      if (e instanceof EntityFileError && folder === SHARED_FOLDER)
        warn(
          "FACTIONS_FOLDER",
          `factions/ is where the factions module keeps its factions, and this file does not read as one (${e.message}${e.line ? `, line ${e.line}` : ""} [${e.code}]), so Bardo skips it.`,
          f.path,
        );
      else if (e instanceof EntityFileError) {
        err(
          "BAD_FILE",
          `${e.message}${e.line ? ` (line ${e.line})` : ""} [${e.code}]`,
          f.path,
        );
        unread.set(f.path.slice(folder.length + 1, -".md".length), kind);
      } else throw e;
    }
  }
  const refused = input.refused ?? [];
  const isRefused = (path: string) => isRefusedPath(refused, path);
  const expected = expectedHashes(input.events.lines);
  // a file the log says a refused folder holds is as there as a refused file
  const refusedEntities = unreadOf(refused, input.events.lines);
  for (const [id, kind] of refusedEntities.ids) unread.set(id, kind);
  const unreadAll: Unread = { ids: unread, folders: refusedEntities.folders };
  /** An id a player's report does not know: nothing about it is read from the files. */
  const aside = (id: string) =>
    input.partyKnown !== undefined && !input.partyKnown.has(id);
  /** Whether an id no file names may be an entity of one of `kinds` check could not read. */
  const mayBe = (id: string, ...kinds: EntityKind[]) =>
    kindOf(id) === undefined &&
    (aside(id) || mayBeUnread(unreadAll, id, kinds.length ? kinds : undefined));
  if (entities.size > MAX_ENTITIES)
    err(
      "TOO_MANY_ENTITIES",
      `More than ${MAX_ENTITIES.toLocaleString("en-US")} entities.`,
    );
  // an id whose file does not parse is of its folder's kind: what names it is no error of its own
  const kindOf = (id: string): EntityKind | undefined =>
    aside(id) ? undefined : (entities.get(id)?.header.kind ?? unread.get(id));
  /** The entity `id` for what lies on a chain of containers: none the party does not know. */
  const holderOf = (id: string) => (aside(id) ? undefined : entities.get(id));
  // what tells a hidden name is also an ordinary word: the words of the campaign's text and log
  const clashOf = nameClashes(
    [...entities.values()].map((e) => e.header),
    [
      ...files
        .filter((f) => !kindForFolder(f.path.split("/")[0] ?? ""))
        .map((f) => f.text),
      ...[...entities.values()].flatMap((e) => [
        e.body,
        ...Object.values(e.header.facts).map(String),
      ]),
      ...input.events.lines.map((l) => l.summary),
    ],
  );
  const secretTokens: { e: Entity; key: string; token: string }[] = [];
  for (const e of entities.values()) {
    const h = e.header;
    if (h.at !== null) {
      const k = kindOf(h.at);
      const line = at(text(e), /^at:/);
      if (!k) {
        // a thing may lie in a container or be carried; anything else stands at a place
        const kinds: EntityKind[] =
          h.kind === "thing"
            ? ["place", "character", "npc", "thing"]
            : ["place"];
        if (!mayBe(h.at, ...kinds))
          err("UNKNOWN_REFERENCE", `Its at: names no entity${line}.`, e.path);
      } else if (
        !(
          k === "place" ||
          (h.kind === "thing" &&
            (k === "character" ||
              k === "npc" ||
              unread.has(h.at) ||
              entities.get(h.at)?.header.capacity !== undefined))
        )
      )
        err(
          "BAD_LOCATION",
          `Its at: names a ${k}${k === "thing" ? " that is no container (it has no capacity:)" : ""}${line}.`,
          e.path,
        );
    }
    // containers made by hand: a loop, nesting too deep, more than a container holds
    if (h.kind === "thing") {
      const seen = new Set([h.id]);
      let depth = 0;
      for (
        let up = h.at === null ? undefined : holderOf(h.at);
        up?.header.kind === "thing";
        up = up.header.at === null ? undefined : holderOf(up.header.at)
      ) {
        if (seen.has(up.header.id)) {
          err(
            "CONTAINER_LOOP",
            `It lies inside ${up.header.id}, which lies inside it: a loop of things.`,
            e.path,
          );
          break;
        }
        seen.add(up.header.id);
        depth++;
      }
      if (depth > MAX_NESTING)
        warn(
          "NESTED_TOO_DEEP",
          `It lies ${depth} containers deep; Bardo nests at most ${MAX_NESTING}.`,
          e.path,
        );
      if (h.capacity !== undefined && usedOf(h.id, entities) > h.capacity)
        warn(
          "CONTAINER_OVERFULL",
          `It holds more than its capacity: ${h.capacity}.`,
          e.path,
        );
    }
    for (const x of h.exits) {
      const k = kindOf(x.to);
      const line = at(text(e), exitLine(x.to));
      if (!k) {
        if (!mayBe(x.to, "place"))
          warn("DANGLING_EXIT", `An exit leads nowhere${line}.`, e.path);
      } else if (k !== "place")
        err("BAD_EXIT", `An exit leads to a ${k}, not a place${line}.`, e.path);
    }
    let tooShort = false;
    let unsearchable = false;
    let nowUnhideable = false;
    let inProse = 0;
    let shownInProse = 0;
    for (const [key, value] of Object.entries(h.secret)) {
      const fit = secretFit(value);
      if (fit === "short") tooShort = true;
      if (fit === "unsearchable") {
        if (NEWLY_RESERVED_SET.has(String(value).trim().toLowerCase()))
          nowUnhideable = true;
        else unsearchable = true;
      }
      const token = secretToken(value);
      if (token === null) continue;
      if (input.gm) secretTokens.push({ e, key, token });
      const n = proseLine({ ...e, text: text(e) }, (l) => hasWord(l, token));
      if (n && (inProse === 0 || n < inProse)) inProse = n;
      // a line where it is joined to text without spaces: views show it there
      const u = proseLine({ ...e, text: text(e) }, (l) =>
        hasJoinedWord(l, token),
      );
      if (u && (shownInProse === 0 || u < shownInProse)) shownInProse = u;
    }
    if (inProse)
      warn(
        "SECRET_IN_PROSE",
        `A secret: value appears in player-visible prose (line ${inProse}); player views show [hidden] there.`,
        e.path,
      );
    if (shownInProse)
      warn(
        "SECRET_SHOWN_IN_PROSE",
        `A secret: value appears in player-visible prose (line ${shownInProse}) joined to text of a script without spaces; player views show it there. Put a space before and after it, or take it out.`,
        e.path,
      );
    if (tooShort)
      err(
        "SECRET_TOO_SHORT",
        "A secret: value is a single character, which player views cannot hide (it would match ordinary text). Use a longer value or move it into the GM-only section.",
        e.path,
      );
    if (nowUnhideable)
      warn(
        "SECRET_NOW_UNHIDEABLE",
        "A secret: value is a word this Bardo now prints in player views (an event's command, a quest's kind or status, a search result's kind, and the like), which the Bardo that made it did not: player views hid it before and no longer hide it where it appears, only the secret field itself. Change it to a more distinctive value.",
        e.path,
      );
    if (unsearchable)
      warn(
        "SECRET_NOT_HIDEABLE",
        'A secret: value is a number, true, false, a word Bardo\'s own output uses (such as order or name) or only punctuation, so player views cannot hide it where it appears; they hide only the secret field itself. Use a more distinctive value if it must stay hidden in prose ("a four-digit code", not the code).',
        e.path,
      );
    // only open facts decide what someone follows: a secret one is ignored, and a party
    // character's is no GM secret (set refuses one), so one written by hand is noted
    const tongueSecrets = Object.keys(h.secret).filter(decidesFollowing);
    if (input.gm && config?.party.includes(h.id) && tongueSecrets.length > 0)
      warn(
        "SECRET_TONGUE",
        `A party character holds ${tongueSecrets.join(", ")} as a secret: only open facts decide what someone follows, so it is ignored; what a party character follows is the party's to know. Make it an open fact (bardo set ${h.id} --reveal ${tongueSecrets[0]}) or remove it.`,
        e.path,
      );
    if (nameInShownAs(h))
      err(
        "SHOWN_AS_REVEALS_NAME",
        "Its shown_as holds the name (or an alias) it should hide, so player views hide nothing. Pick a shown_as that does not name it, or remove shown_as.",
        e.path,
      );
    else if (
      [...entities.values()].some((o) => shownAsHoldsOtherName(h, o.header))
    )
      err(
        "SHOWN_AS_REVEALS_NAME",
        "Its shown_as holds the name (or an alias) another entity hides behind its own shown_as, so player views would show one name in place of the other. Pick a shown_as that names nobody.",
        e.path,
      );
    // a party view never names the file: two disguises that share a name are one secret
    const clash = clashOf(h);
    if (clash && input.gm) warn(clash, NAME_CLASH_TEXT[clash], e.path);
    if (idRevealsName(h))
      warn(
        "ID_REVEALS_NAME",
        "Its id holds a word of the name hidden behind shown_as. Player views hide that id, but prefer a neutral one (bardo add makes it from shown_as).",
        e.path,
      );
    // a party check never says that a place is secret
    else if (
      input.gm &&
      h.kind === "place" &&
      h.hidden === true &&
      !/^place-\d+$/.test(h.id) &&
      idRevealsName({ ...h, shownAs: h.shownAs ?? "" })
    )
      warn(
        "ID_REVEALS_NAME",
        "This secret place's id holds a word of its name, so a command line such as bardo exit <place> <id> gives the name away. Player views hide that id, but prefer a neutral one: bardo add makes place-<n> for a secret place.",
        e.path,
      );
    if (h.shownAs !== undefined && h.name.length >= 3) {
      const name = h.name.toLowerCase();
      const n = proseLine({ ...e, text: text(e) }, (l) =>
        l.toLowerCase().includes(name),
      );
      if (n)
        warn(
          "NAME_IN_PROSE",
          `The real name appears in player-visible prose (line ${n}); player views show shown_as there.`,
          e.path,
        );
    }
  }
  if (config)
    for (const id of config.party) {
      const k = kindOf(id);
      if (k !== "character" && !mayBe(id, "character"))
        err(
          "BAD_PARTY",
          `Party member ${config.party.indexOf(id) + 1} is not a character.`,
          "bardo.json",
        );
    }

  let claims = 0;
  const allClaims: Claim[] = [];
  for (const f of files) {
    if (!f.path.startsWith("knowledge/")) continue;
    const { holder, part } = knowledgePartOf(f.path);
    const before = knowledgePath(holder, part - 1);
    if (part > 1 && !files.some((o) => o.path === before))
      err(
        "BAD_FILE",
        `${before} is missing, so Bardo reads nothing from this file or past it: put it back.`,
        f.path,
      );
    const k = parseKnowledge(f.text);
    if (!k.ok) {
      err(
        "BAD_FILE",
        `The knowledge file does not parse: ${k.issues.join(", ")}.`,
        f.path,
      );
      continue;
    }
    if (k.holder !== holder)
      err(
        "BAD_FILE",
        "Its holder marker does not match its file name.",
        f.path,
      );
    const hk = kindOf(holder);
    if (
      hk !== "character" &&
      hk !== "npc" &&
      !mayBe(holder, "character", "npc")
    )
      warn("UNKNOWN_HOLDER", "Its holder is not a character or NPC.", f.path);
    claims += k.claims.length;
    allClaims.push(...k.claims);
  }
  const claimed = new Set<string>();
  for (const c of allClaims) {
    const key = `${c.holder} ${c.id}`;
    if (claimed.has(key))
      err(
        "BAD_FILE",
        `Claim ${c.id} is in two of ${c.holder}'s knowledge files.`,
        knowledgePath(c.holder),
      );
    claimed.add(key);
  }
  for (const c of allClaims)
    if (
      c.about.kind === "name" &&
      kindOf(c.about.id) === undefined &&
      !mayBe(c.about.id)
    )
      warn(
        "UNKNOWN_REFERENCE",
        `A name claim (${c.id}) points at an entity that does not exist.`,
        `knowledge/${c.holder}.md`,
      );

  if (config && secretTokens.length > 0) {
    const collides = secretCollisions({
      config,
      entities,
      claims: allClaims,
      events: input.events.lines,
      dice: input.dice.lines,
      quests: partyQuests(files),
      threads: partyThreads(files),
      clocks: input.clocks ?? [],
    });
    for (const { e, key, token } of secretTokens) {
      const hit = collides(e, token);
      if (hit)
        warn(
          "SECRET_COLLIDES",
          `Its secret: ${key} is "${token}", which player views hide wherever it appears, so they show [hidden] where they now show ${hit}. Make the value more specific ("the cellar key", not "key").`,
          e.path,
        );
    }
  }
  const recorded = recordedApprovals(input.events.lines);
  const ruleIds = new Set<string>();
  const growthFiles = { advancement: 0, supplies: 0 };
  for (const f of files) {
    const m = /^rules\/([^/]+)\.md$/.exec(f.path);
    if (!m) continue;
    const kind = ruleKindOf(f.text);
    if (
      kind === "advancement" ||
      kind === "creation" ||
      kind === "supplies" ||
      kind === "activity"
    ) {
      const g =
        kind === "advancement"
          ? parseAdvancement(f.text)
          : kind === "creation"
            ? parseCreation(f.text)
            : kind === "activity"
              ? parseActivity(f.text)
              : parseSupplies(f.text);
      if (!g.ok) err("BAD_RULE", `${growthProblem(kind, g)}.`, f.path);
      else if (g.rule.id !== m[1])
        warn(
          "ID_MISMATCH",
          `The file name does not match its id${at(f.text, /^id:/)}.`,
          f.path,
        );
      if (g.ok && isDraftRule(f.text))
        warn(
          "RULE_PENDING",
          g.rule.id === m[1]
            ? `The ${kind} rule waits for the player's approval, so nothing uses it yet. Show it to the player, then run bardo rules approve ${g.rule.id} after a yes.`
            : `The ${kind} rule waits for the player's approval, but its id: line does not match its file name, so it cannot be approved: make them match first.`,
          f.path,
        );
      // the stock the supplies are counters of: a thing or a character there is
      if (
        g.ok &&
        "stock" in g.rule &&
        kindOf(g.rule.stock) !== "thing" &&
        kindOf(g.rule.stock) !== "character" &&
        kindOf(g.rule.stock) !== "npc" &&
        !mayBe(g.rule.stock, "thing", "character", "npc")
      )
        warn(
          "UNKNOWN_REFERENCE",
          `The supplies rule's stock names no thing or character${at(f.text, /^stock:/)}: no journey spends any.`,
          f.path,
        );
      if (kind === "supplies" && growthFiles.supplies++ === 1)
        err(
          "BAD_RULE",
          "A campaign has one supplies rule: this is a second one. Merge them, or remove one.",
          f.path,
        );
      if (kind === "advancement" && growthFiles.advancement++ === 1)
        err(
          "BAD_RULE",
          "A campaign has one advancement rule: this is a second one. Merge them, or remove one.",
          f.path,
        );
      continue;
    }
    const r = parseRuleFile(f.text);
    if (!r.ok) {
      err(
        "BAD_RULE",
        `The rule does not read [${r.issue}]${r.line ? ` (line ${r.line})` : ""}.`,
        f.path,
      );
      continue;
    }
    if (!r.rule) continue;
    ruleIds.add(r.rule.id);
    if (r.rule.id !== m[1])
      warn(
        "ID_MISMATCH",
        `The file name does not match its id${at(f.text, /^id:/)}; bardo roll --check reads rules/<id>.md.`,
        f.path,
      );
    if (ruleApproval(r.rule, f.text, recorded) === "changed")
      err(
        "CHECK_CHANGED",
        "The rule is marked approved, but it changed after bardo rules approve (or was never approved with it). Show it to the player and approve it again only after a yes.",
        f.path,
      );
  }
  // A GM-only table: its file says so, or the log made it with --gm (a file since deleted or broken).
  const gmTablePaths = new Set([
    ...files.flatMap((f) =>
      /^tables\/[^/]+\.md$/.test(f.path) && isGmTableText(f.text)
        ? [f.path]
        : [],
    ),
    ...[...gmLoggedTables(input.events.lines)].map(tablePath),
  ]);
  const tables = new Map<string, Table>();
  for (const f of files) {
    const m = /^tables\/([^/]+)\.md$/.exec(f.path);
    if (!m) continue;
    const t = parseTableFile(f.text);
    if (!t.ok) {
      err(
        "BAD_TABLE",
        `The table does not read: ${tableIssueText(t.issue)}${t.line ? ` (line ${t.line})` : ""}.`,
        f.path,
      );
      continue;
    }
    if (t.table.id !== m[1]) {
      warn(
        "ID_MISMATCH",
        `The file name does not match its id${at(f.text, /^id:/)}; bardo table roll reads tables/<id>.md.`,
        f.path,
      );
      continue;
    }
    tables.set(t.table.id, t.table);
  }
  if (config && isModuleOn(config, "oracle"))
    for (const id of TWIST_TABLES)
      if (
        !files.some((f) => f.path === tablePath(id)) &&
        !isRefused(tablePath(id))
      )
        warn(
          "ORACLE_TABLE_MISSING",
          `The oracle is on, but its twist table tables/${id}.md is missing, so bardo oracle refuses. Copy the starter one back: bardo table add ${id} --from starter:${id}.`,
          tablePath(id),
        );
  const tableIssues = crossTableIssues(tables);
  // a table check could not read is reported once, as its BAD_FILE; what one that names it
  // can make is not known, so it is still skipped below
  for (const [id, issue, detail] of tableIssues)
    if (!(issue === "UNKNOWN_TABLE" && isRefused(tablePath(detail))))
      err(
        "BAD_TABLE",
        crossIssueText(
          issue,
          detail,
          input.gm === true,
          gmTablePaths.has(tablePath(id)) ||
            gmTablePaths.has(tablePath(detail)),
        ),
        tablePath(id),
      );
  if (
    config &&
    isModuleOn(config, "oracle") &&
    !tableIssues.some(([id]) => isMember(TWIST_TABLES, id))
  ) {
    const most = questionWorstRolls(tables);
    if (most !== null && most > MAX_TABLE_ROLLS)
      err("BAD_TABLE", twistTooManyRolls(most).message);
  }
  for (const t of tables.values()) {
    if (tableIssues.some(([id]) => id === t.id)) continue;
    const limit = tableCountLimit(t, tables);
    if (limit < MAX_TABLE_COUNT) {
      const w = countLimitedWarning(
        input.gm !== true && t.gm ? null : t.id,
        limit,
      );
      warn(w.code, w.message, tablePath(t.id));
    }
  }
  const textOf = (path: string) =>
    files.find((f) => f.path === path)?.text ?? null;
  const { world, parsed } = readWorld(
    {
      pack: input.packText ?? null,
      calendar: textOf(CALENDAR_PATH),
      geography: textOf(GEOGRAPHY_PATH),
      history: textOf(HISTORY_PATH),
      markets: textOf(MARKETS_PATH),
      atlas: textOf(ATLAS_PATH),
    },
    config?.world,
  );
  const zero = textOf(SESSION_ZERO_PATH);
  if (zero !== null) {
    const z = parseSessionZero(zero);
    if (!z.ok)
      err(
        "BAD_FILE",
        `Session zero does not read (${z.issues.join(", ")}).`,
        SESSION_ZERO_PATH,
      );
  }
  for (const f of files) {
    const story = /^story\/(threads|clues)\/([^/]+)\.md$/.exec(f.path);
    if (!story) continue;
    const p = story[1] === "threads" ? parseThread(f.text) : parseClue(f.text);
    if (!p.ok)
      err(
        "BAD_FILE",
        `The ${story[1] === "threads" ? "thread" : "clue"} does not read (${p.issues.join(", ")}).`,
        f.path,
      );
    else if (p.value.id !== story[2])
      warn(
        "ID_MISMATCH",
        "The file name does not match its id; Bardo reads it by its file name.",
        f.path,
      );
  }
  for (const f of files) {
    if (!/^story\/sessions\/[^/]+\.md$/.test(f.path)) continue;
    const p = parsePlaySession(f.text);
    if (!p.ok)
      err(
        "BAD_FILE",
        `The play session does not read (${p.issues.join(", ")}).`,
        f.path,
      );
    else if (playSessionPath(p.value.no) !== f.path)
      warn(
        "ID_MISMATCH",
        "The file name does not match its session number; Bardo reads it by its file name.",
        f.path,
      );
  }
  const questsText = textOf(QUESTS_PATH);
  if (questsText !== null) {
    const q = parseQuests(questsText);
    if (!q.ok)
      err(
        "BAD_FILE",
        `The quests do not read (${q.issues.join(", ")}).`,
        QUESTS_PATH,
      );
  }
  // the table's limits and players: a file Bardo cannot read is an error, so check --accept never
  // adopts one
  const bardos = bardoWritten(input.events.lines);
  for (const f of files) {
    const t = tableFileIssue(f.path, f.text, bardos.has(f.path));
    if (t === null) continue;
    if (t.level === "error") err(t.code, t.message, f.path);
    else warn(t.code, t.message, f.path);
  }
  const calendarDef = world.calendar;
  if (parsed.calendar && !parsed.calendar.ok)
    err(
      "BAD_CALENDAR",
      `${calendarProblem(parsed.calendar.issues)}; time shows as Day N, HH:MM until it is fixed.`,
      CALENDAR_PATH,
    );

  if (parsed.calendar?.ok && parsed.calendar.draft)
    warn(
      "RULE_PENDING",
      "The calendar waits for the player's approval, so time shows as Day N, HH:MM. Show it to the player, then run bardo rules approve calendar after a yes.",
      CALENDAR_PATH,
    );

  const pack = world.pack;
  const badPack = parsed.pack?.ok === false ? parsed.pack : null;
  const packBroken = badPack !== null;
  if (badPack)
    err(
      "BAD_PACK",
      `The world pack does not read: ${packIssueText(badPack.issues)}. Fix it, or run bardo world pack use default.`,
      PACK_PATH,
    );
  else
    for (const pair of silentForms(pack))
      warn(
        "PEOPLE_NAMES_NOTHING",
        `bardo name cannot make any name for ${pair} of the world pack: its sound makes only names that are too short or hard to say, or its forms need words the people lacks.`,
        PACK_PATH,
      );
  const settlements = new Set<string>();
  const geo = parsed.geography;
  if (geo) {
    if (!geo.ok)
      err(
        "BAD_WORLD_FILE",
        `The world geography does not read (${geo.issues.join(", ")}).`,
        GEOGRAPHY_PATH,
      );
    else {
      const ids = new Set(geo.doc.places.map((p) => p.id));
      for (const p of geo.doc.places) {
        if (p.kind === "settlement") settlements.add(p.id);
        if (!Object.hasOwn(pack.terrains, p.terrain))
          warn(
            "UNKNOWN_TERRAIN",
            "A place's terrain is not in the world pack, so its weather is mild.",
            GEOGRAPHY_PATH,
          );
        if (p.parent !== null && !ids.has(p.parent))
          err(
            "UNKNOWN_REFERENCE",
            "A place's parent is not in the file.",
            GEOGRAPHY_PATH,
          );
        if (
          (p.kind === "settlement" || p.kind === "landmark") &&
          kindOf(p.id) !== "place" &&
          !mayBe(p.id, "place")
        )
          warn(
            "WORLD_PLACE_MISSING",
            "A settlement or site of the world map has no place file under places/.",
            GEOGRAPHY_PATH,
          );
      }
    }
  }
  const hist = parsed.history;
  if (hist) {
    if (!hist.ok)
      err(
        "BAD_WORLD_FILE",
        `The world history does not read (${hist.issues.join(", ")}).`,
        HISTORY_PATH,
      );
    else if (
      validateHistory(
        settlements,
        hist.doc,
        pack,
        parsed.atlas?.ok ? realmIds(parsed.atlas.doc) : null,
      ).length
    )
      warn(
        "BAD_HISTORY",
        "The world history contradicts itself or names a settlement the geography does not hold.",
        HISTORY_PATH,
      );
  }
  if (parsed.atlas && !parsed.atlas.ok)
    err(
      "BAD_WORLD_FILE",
      `The world atlas does not read (${parsed.atlas.issues.join(", ")}).`,
      ATLAS_PATH,
    );
  const mkts = parsed.markets;
  if (mkts) {
    if (!mkts.ok)
      err(
        "BAD_WORLD_FILE",
        `The world markets do not read (${mkts.issues.join(", ")}).`,
        MARKETS_PATH,
      );
    else {
      const lacking = goodsLacking(pack, mkts.doc);
      if (lacking.length && !packBroken)
        err(
          "PACK_LACKS_GOOD",
          `The world pack lacks goods the world markets name (${lacking.slice(0, 8).join(", ")}${lacking.length > 8 ? ", ..." : ""}), so the world is left out of the views. Add them back to the pack's goods (any price); the generated files keep the words they were made with.`,
          PACK_PATH,
        );
    }
    if (mkts.ok && mkts.doc.some((p) => !settlements.has(p.settlementId)))
      warn(
        "UNKNOWN_REFERENCE",
        "A market names a settlement the world geography does not hold.",
        MARKETS_PATH,
      );
  }
  for (const e of entities.values())
    if (
      e.header.exits.some(
        (x) =>
          x.kind !== undefined &&
          !Object.hasOwn(structureOf(pack).routes, x.kind),
      )
    )
      warn(
        "UNKNOWN_WAY_KIND",
        "An exit names a kind of way the world pack's routes do not hold, so Bardo times it by its own defaults (an exit of no kind, or m14's road, trail and river).",
        e.path,
      );
  for (const e of entities.values()) {
    const r = e.header.routine;
    if (!r) continue;
    for (const id of [r.home, ...r.slots.map((s) => s.place)])
      if (kindOf(id) !== "place" && !mayBe(id, "place"))
        err(
          "UNKNOWN_REFERENCE",
          `Its routine names ${kindOf(id) ? `a ${kindOf(id)}` : "no entity"} where a place belongs${at(text(e), /^routine:/)}.`,
          e.path,
        );
    const c = routineOf(e.header.id, r, calendarDef);
    if (!c.ok)
      err(
        "BAD_ROUTINE",
        `Its routine cannot be used (${c.code})${at(text(e), /^routine:/)}: slots must fit the day, not overlap, and name the calendar's weekdays.`,
        e.path,
      );
  }
  // A module that is off keeps its files, which are checked above, but not its gameplay.
  const combat =
    config && isModuleOn(config, "combat")
      ? combatChoice(config)
      : { kind: "unset" as const };
  if (config)
    for (const id of unknownModules(config))
      warn(
        "UNKNOWN_MODULE",
        `bardo.json names the module “${id}”, which this Bardo does not know (a newer Bardo's, or a typo); it stays off.`,
        "bardo.json",
      );
  if (
    combat.kind === "rule" &&
    !ruleIds.has(combat.rule) &&
    !isRefused(`rules/${combat.rule}.md`)
  )
    warn(
      "UNKNOWN_RULE",
      '"combat" names a rule that has no file under rules/.',
      "bardo.json",
    );

  for (const n of input.events.bad)
    err(
      "BAD_LOG",
      `${input.gm === true ? `Line ${n}` : "A line"} of the event log does not parse. If it is the torn last line of an interrupted command, bardo check --fix repairs it.`,
      ".bardo/events.jsonl",
    );
  for (const n of input.dice.bad)
    err(
      "BAD_LOG",
      `${input.gm === true ? `Line ${n}` : "A line"} of the dice log does not parse. If it is the torn last line of an interrupted command, bardo check --fix repairs it.`,
      ".bardo/dice.jsonl",
    );
  const seqs = input.events.lines.map((e) => e.seq);
  if (seqs.some((s, i) => s <= (seqs[i - 1] ?? Number.NEGATIVE_INFINITY)))
    err("BAD_LOG", "Event numbers are not increasing.", ".bardo/events.jsonl");
  else if (!input.events.bad.length) {
    // each event takes the next number, so a gap is lines deleted from the log, or a command
    // that stopped before its event and whose journal was then removed by hand (#73). A warning:
    // the campaign still works, and nothing can put the event back but a copy.
    const gaps = seqs.flatMap((s, i) => {
      const before = seqs[i - 1];
      return before !== undefined && s > before + 1
        ? [s - 1 === before + 1 ? `${before + 1}` : `${before + 1}-${s - 1}`]
        : [];
    });
    const one = gaps.length === 1 && !gaps[0]?.includes("-");
    // a player's report names no number: the campaign's would be one it may not know (#96)
    if (gaps.length)
      warn(
        "EVENTS_MISSING",
        `${input.gm !== true ? (one ? "An event is" : "Events are") : `${one ? "Event" : "Events"} ${gaps.join(", ")} ${one ? "is" : "are"}`} not in the event log: lines were deleted from it, or a command stopped and its .bardo/pending.json was removed by hand. If lines were deleted, put the log back from a copy or version control; history skips the missing events.`,
        ".bardo/events.jsonl",
      );
  }
  const rollLines = new Map(
    input.dice.lines.flatMap((d) => (d.type === "roll" ? [[d.id, d]] : [])),
  );
  const madeBy = new Map<string, number>();
  for (const e of input.events.lines)
    for (const id of e.rolls) {
      madeBy.set(id, e.seq);
      if (!rollLines.has(id))
        err(
          "ROLL_NOT_LOGGED",
          input.gm === true
            ? `Event ${e.seq} made roll ${id}, which is not in the dice log.`
            : "An event made a roll that is not in the dice log.",
          ".bardo/dice.jsonl",
        );
    }
  for (const d of rollLines.values())
    if (madeBy.get(d.id) !== d.seq)
      err(
        "ROLL_WITHOUT_EVENT",
        input.gm === true
          ? `Roll ${d.id} is in the dice log, but event ${d.seq} did not make it.`
          : "A roll in the dice log was not made by the event it names.",
        ".bardo/dice.jsonl",
      );
  const voided = voidedRolls(input.dice.lines);
  const rerolls: ReadonlyMap<
    string,
    Pick<Reroll, "of" | "reverted">
  > = input.gm === true
    ? rerollsOf(input.dice.lines, input.events.lines)
    : input.seen !== undefined
      ? seenRerolls(input.seen.log, input.seen.read)
      : new Map();
  // the GM's: two rolls a label alone parts
  const labelled =
    input.gm === true
      ? labelledRepeatsOf(input.dice.lines, input.events.lines)
      : new Map<string, Reroll>();
  // The party's counts, like its warnings, leave GM-only rolls out: they never learn one happened.
  // With its sight log, also every roll it did not see (an NPC's far away): only those its sight
  // log shows count or warn (#96), by its line, by the dice it weighs for re-rolls, or as its own.
  const seenRolls =
    input.gm === true || input.seen === undefined
      ? null
      : new Set(
          input.seen.log.flatMap(({ sight }) => [
            ...sight.rolls,
            ...(sight.keys ?? []).map((k) => k.id),
            ...(sight.dice ?? []).map((d) => d.id),
          ]),
        );
  let rolls = 0;
  let voidedSeen = 0;
  for (const d of input.dice.lines) {
    if (d.type !== "roll") continue;
    if (d.gm === true && input.gm !== true) continue;
    if (seenRolls !== null && !seenRolls.has(d.id)) continue;
    rolls++;
    if (voided.has(d.id)) voidedSeen++;
    if (d.reason === null && d.check === null && !voided.has(d.id))
      warn(
        "ROLL_WITHOUT_REASON",
        `Roll ${d.id} has no reason.`,
        ".bardo/dice.jsonl",
      );
    const of = rerolls.get(d.id);
    if (of)
      warn(
        "REROLL",
        `Roll ${d.id} repeats ${of.of} ${rerollBetween(of)}.`,
        ".bardo/dice.jsonl",
      );
    const tagged = labelled.get(d.id);
    if (tagged)
      warn(
        "LABELLED_REPEAT",
        `Roll ${d.id} repeats ${tagged.of} ${rerollBetween(tagged)}, but for its label: make sure they are separate rolls.`,
        ".bardo/dice.jsonl",
      );
  }

  const baseline =
    input.events.lines.length === 0 && input.events.bad.length === 0;
  const handEdits: { path: string; hash: Sha256 | null }[] = [];
  const present = new Map(files.map((f) => [f.path, f.hash]));
  for (const f of files) {
    if (!isTrackedPath(f.path) || baseline) continue;
    const want = expected.get(f.path);
    if (want === f.hash) continue;
    handEdits.push({ path: f.path, hash: f.hash });
    warn(
      "HAND_EDIT",
      want === undefined || want === null
        ? "Bardo did not write this file."
        : "This file changed outside Bardo.",
      f.path,
    );
  }
  for (const [path, want] of expected)
    if (
      want !== null &&
      !present.has(path) &&
      isTrackedPath(path) &&
      !isRefused(path)
    ) {
      handEdits.push({ path, hash: null });
      warn("HAND_EDIT", "This file was deleted outside Bardo.", path);
    }

  // A GM-only thread or clue: its file says so, or the log made it with --gm.
  const gmStoryPaths = new Set([
    ...files.flatMap((f) => {
      if (!/^story\/(threads|clues)\//.test(f.path)) return [];
      const p = f.path.startsWith("story/threads/")
        ? parseThread(f.text)
        : parseClue(f.text);
      return !p.ok || p.value.gm ? [f.path] : [];
    }),
    ...input.events.lines.flatMap((e) =>
      e.data.gm !== true
        ? []
        : e.command === "thread" && typeof e.data.thread === "string"
          ? [threadPath(e.data.thread)]
          : e.command === "clue" && typeof e.data.clue === "string"
            ? [cluePath(e.data.clue)]
            : [],
    ),
  ]);
  // The party view names a GM-only table's file only as GM_TABLE, a GM-only thread's or clue's
  // (or one that does not read) as GM_STORY; check --gm gives the path.
  const shown = (i: Issue): Issue =>
    input.gm !== true && i.path !== undefined && gmTablePaths.has(i.path)
      ? {
          ...i,
          message: `${i.message} (bardo check --gm names the file.)`,
          path: GM_TABLE,
        }
      : input.gm !== true && i.path !== undefined && gmStoryPaths.has(i.path)
        ? {
            ...i,
            message:
              "A GM-only story file has an issue: bardo check --gm names it.",
            path: GM_STORY,
          }
        : i;
  return {
    errors: errors.map(shown),
    warnings: warnings.map(shown),
    gmTablePaths: [...gmTablePaths],
    counts: {
      entities: entities.size,
      claims,
      events: input.events.lines.length,
      rolls,
      voided: voidedSeen,
      rerolls: rerolls.size,
    },
    handEdits,
  };
}

export function decideAccept(
  report: CheckReport,
  ctx: CommitContext,
): Plan | Refusal {
  if (report.errors.length)
    return refuse(
      "CHECK_FAILED",
      `check found ${report.errors.length} error(s).`,
      "Fix them, then run check --accept.",
    );
  return plan({
    command: "accept",
    summary: `Accepted ${report.handEdits.length} hand-edited file(s)`,
    data: { files: report.handEdits.map((h) => h.path) },
    adopt: report.handEdits,
    undoable: false,
    output: { accepted: report.handEdits.map((h) => h.path), seq: ctx.seq },
  });
}
