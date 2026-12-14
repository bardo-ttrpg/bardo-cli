import type { CampaignConfig } from "../campaign/config.ts";
import type { Claim } from "../knowledge/knowledge.ts";
import type { DiceLine, EventLine } from "../log/events.ts";
import { gmOnlyLines } from "../secrets.ts";
import { eventContext } from "../sight/history.ts";
import { sightLogOf } from "../sight/perceive.ts";
import { resolveNames } from "../sight/sight.ts";
import type { ProgressClock } from "../story/clocks.ts";
import type { Quest } from "../story/quests.ts";
import type { Thread } from "../story/threads.ts";
import { hasWord, makeLens } from "../views/lens.ts";
import { retiredOf, viewClaims } from "../views/viewLens.ts";
import type { Entity } from "../world.ts";
import { knownSets } from "./known.ts";
import { questVisible } from "./quest.ts";

/** What check reads to find what the party sees today. */
export interface PartyWorld {
  readonly config: CampaignConfig;
  readonly entities: ReadonlyMap<string, Entity>;
  readonly claims: readonly Claim[];
  readonly events: readonly EventLine[];
  readonly dice: readonly DiceLine[];
  readonly quests: readonly Quest[];
  readonly threads: readonly Thread[];
  readonly clocks: readonly ProgressClock[];
}

/** One string a party view shows, and what to call it to the GM. */
interface Shown {
  readonly text: string;
  readonly what: string;
  /** The entity whose own prose it is: a secret of its own is SECRET_IN_PROSE's to report. */
  readonly prose?: Entity;
}

/**
 * Every string a party view shows today (the lens's own reading of it, before any secret hides
 * a word of it): the names the party knows an entity by (a learned name once learned, else its
 * shown-as; no view prints an alias), the claims it holds, the prose, facts, counters and conditions of the entities it has met (not a
 * faction's, not a name it only knows of), the quests it sees, the threads and clocks that are
 * not the GM's, and each line of the history it saw. What the party has not met is left out:
 * a secret that would hide its name once it does is not reported until then.
 */
function shownToParty(w: PartyWorld) {
  const party = { kind: "party" } as const;
  const own = (id: string) =>
    w.claims.filter((c) => c.holder === id) as readonly Claim[];
  const claims = viewClaims(party, w.config, w.entities, own);
  const lens = makeLens(party, {
    config: w.config,
    entities: w.entities,
    claims,
    retired: retiredOf(w.events),
  });
  const log = sightLogOf(lens, {
    events: w.events,
    dice: w.dice,
    claims,
  });
  const { known, nameOnly } = knownSets(
    {
      entities: w.entities,
      events: w.events,
      context: eventContext(w.events, claims),
      claims,
      log,
    },
    lens,
  );
  // the name a view writes before any secret hides a word of it (display redacts)
  const nameOf = (id: string) => {
    const h = w.entities.get(id)?.header;
    return h === undefined
      ? lens.display(id).name
      : lens.knows(id)
        ? h.name
        : (h.shownAs ?? h.name);
  };
  const shown: Shown[] = [];
  const add = (
    what: string,
    text: string | null | undefined,
    prose?: Entity,
  ) => {
    if (text !== null && text !== undefined && text !== "")
      shown.push({ what, text, ...(prose ? { prose } : {}) });
  };
  for (const id of known) {
    const e = w.entities.get(id);
    if (!e) continue;
    const h = e.header;
    add(`the name of ${e.path}`, nameOf(id));
    if (nameOnly.has(id) || h.kind === "faction") continue;
    const lines = e.body.replace(/\r\n/g, "\n").split("\n");
    const gm = gmOnlyLines(lines.join("\n"));
    add(`the text of ${e.path}`, lines.filter((_, n) => !gm[n]).join("\n"), e);
    for (const v of Object.values(h.facts))
      add(`a fact of ${e.path}`, String(v));
    for (const k of [...Object.keys(h.counters), ...h.conditions])
      add(`a counter or condition of ${e.path}`, k);
  }
  // what the party knows (its "Knows" lines): the claims it holds and has not forgotten
  for (const c of claims)
    if (c.aware && c.state !== "forgotten" && !c.gmOnly)
      add("a claim the party holds", c.asserts);
  for (const q of w.quests)
    if (questVisible(q, lens, claims))
      for (const t of [
        q.title,
        q.goal,
        q.stakes,
        q.outcome,
        ...q.steps.map((s) => s.text),
      ])
        add(`the quest "${q.title}"`, t);
  for (const t of w.threads)
    if (!t.gm) for (const x of [t.text, t.outcome]) add("a thread", x);
  for (const c of w.clocks) if (c.gm !== true) add("a clock", c.name);
  for (const s of log)
    add(
      "the party's history",
      s.sight.line === null
        ? null
        : resolveNames(s.sight.line, {
            display: (id) => ({ name: nameOf(id) }),
            textName: lens.textName,
          }),
    );
  return { lens, shown };
}

/**
 * For a secret token: what a party view shows today that the token would blank out, worded for
 * the GM ("the name of npcs/a.md, a thread and 1 more"), or "" when nothing, or when the
 * party's lens does not hide the value (the party learned it). The same reading the views
 * use (hasWord), so it fires exactly when a party view shows `[hidden]` in place of text.
 */
export function secretCollisions(
  w: PartyWorld,
): (owner: Entity, token: string) => string {
  const { lens, shown } = shownToParty(w);
  return (owner, token) => {
    if (lens.redact(token) === token) return "";
    const found = [
      ...new Set(
        shown
          .filter((s) => s.prose !== owner && hasWord(s.text, token))
          .map((s) => s.what),
      ),
    ];
    const first = found.slice(0, 3).join(", ");
    return found.length > 3 ? `${first} and ${found.length - 3} more` : first;
  };
}
