import type { CampaignConfig } from "../campaign/config.ts";
import { type Refusal, refuse } from "../errors.ts";
import {
  type Claim,
  claimId,
  eventId,
  type Ref,
} from "../knowledge/knowledge.ts";
import { witnessesOf } from "../knowledge/witnesses.ts";
import { knowledgeWrite } from "../knowledge/write.ts";
import {
  type Hearing,
  hearingOf,
  knownLanguage,
  type Tongues,
} from "../languages/speakers.ts";
import {
  badLine,
  type FileWrite,
  type Plan,
  plan,
  validLine,
} from "../plan.ts";
import { appendSessionLine, sessionPath } from "../story/sessionLog.ts";
import type { CalendarDef } from "../time/calendar.ts";
import type { Lens } from "../views/lens.ts";
import { placeOf } from "../world/perception.ts";
import { standingAt } from "../world/whereabouts.ts";
import {
  type CommitContext,
  type Entity,
  type Knowledge,
  saltOf,
} from "../world.ts";

export interface RecordInput {
  readonly text: string;
  readonly who: readonly string[] | null;
  readonly gm: boolean;
  readonly at: string | null;
  /** The language it was said in (languages module): only those who speak it follow it. */
  readonly in?: string | null;
}

export interface RecordOutput {
  readonly event: string;
  readonly text?: string;
  readonly gm: boolean;
  readonly place: string | null;
  readonly witnesses: readonly string[];
  readonly session: string;
  /** Witnesses whose knowledge file is full: they did not learn it. No view prints this as it is. */
  readonly unwritten?: readonly string[];
  readonly inLanguage?: string;
  readonly languageName?: string;
}

/**
 * A record as the view may see it: the place and witnesses named as the view knows them, with
 * ids only for names it has learned (review r3 F5).
 */
export const recordView = (o: RecordOutput, lens: Lens) => ({
  ...o,
  place: o.place === null ? null : lens.display(o.place),
  witnesses: o.witnesses.map((id) => lens.display(id)),
});

/** Where the party stands, when every placed member stands in the same place. */
export function partyPlace(
  config: CampaignConfig,
  entities: ReadonlyMap<string, Entity>,
) {
  const places = new Set(
    config.party.flatMap((id) => {
      const e = entities.get(id);
      const at = e ? placeOf(e, entities) : null;
      return at ? [at] : [];
    }),
  );
  const [only = null] = places;
  return places.size === 1 ? only : null;
}

/** Where the event happens: --at, else the party's place. Refuses an --at that is no place. */
export function eventPlace(
  input: Pick<RecordInput, "at">,
  config: CampaignConfig,
  entities: ReadonlyMap<string, Entity>,
): string | null | Refusal {
  if (input.at !== null) {
    const e = entities.get(input.at);
    if (!e)
      return refuse("UNKNOWN_ENTITY", `Nothing has the id “${input.at}”.`);
    if (e.header.kind !== "place")
      return refuse("NOT_A_PLACE", `“${input.at}” is not a place.`);
    return input.at;
  }
  return partyPlace(config, entities);
}

export function decideRecord(
  input: RecordInput,
  world: {
    readonly config: CampaignConfig;
    readonly entities: ReadonlyMap<string, Entity>;
    readonly knowledge: (holder: string) => Knowledge;
    readonly session: string | null;
    readonly calendar?: CalendarDef | null;
    /** The world's languages, for --in. */
    readonly tongues?: Tongues;
  },
  ctx: CommitContext,
): Plan<RecordOutput> | Refusal {
  if (!validLine(input.text))
    return refuse("BAD_TEXT", badLine("The record", input.text));
  const standing = standingAt(
    world.entities,
    world.calendar ?? null,
    ctx.minute,
  );
  const place = eventPlace(input, world.config, standing);
  if (place !== null && typeof place === "object") return place;
  const w = witnessesOf(standing, {
    place,
    gm: input.gm,
    who: input.who,
  });
  if ("_tag" in w) return w;
  let hearing: Hearing | null = null;
  if (input.in != null) {
    if (!world.tongues) return refuse("INTERNAL");
    const lang = knownLanguage(input.in, world.tongues);
    if (typeof lang !== "string") return lang;
    hearing = hearingOf(w.holders, standing, lang, world.tongues);
  }
  const ev = eventId(ctx.seq);
  const about: Ref = { kind: "event", id: ev };
  const changes: FileWrite[] = [];
  // Speech in a language teaches only those who follow it, which may be a --gm fact; the event
  // still writes every witness's knowledge file, so the files it touches (what undo lists) are
  // the witnesses', whoever followed it.
  // A full file never blocks the record (as with time's witnesses): the claim goes unwritten.
  const unwritten: string[] = [];
  for (const holder of w.holders) {
    if (hearing !== null && !hearing.understood.includes(holder)) {
      const same = knowledgeWrite(world.knowledge(holder), []);
      if (!("_tag" in same)) changes.push(same);
      continue;
    }
    const claim: Claim = {
      id: claimId(ev, holder, about, saltOf(ctx)),
      holder,
      about,
      mode: "observed",
      aware: true,
      state: "active",
      asserts: input.text,
      source: { kind: "event", ref: ev },
      sourceRevision: ctx.seq,
      at: ctx.seq,
      time: ctx.minute,
      secret: false,
    };
    const write = knowledgeWrite(world.knowledge(holder), [claim]);
    if (!("_tag" in write)) changes.push(write);
    else if (write.code === "TOO_MANY_CLAIMS") unwritten.push(holder);
    else return write;
  }
  const session = sessionPath(ctx.today);
  const said = hearing ? `[in ${hearing.languageName}] ` : "";
  changes.push({
    path: session,
    content: appendSessionLine(
      world.session,
      ctx.today,
      `- ${said}${input.text} <!-- ${ev} -->`,
      input.gm,
    ),
  });
  const partyFollows =
    hearing === null ||
    hearing.understood.some((h) => world.config.party.includes(h));
  return plan({
    command: "record",
    summary: `${input.gm ? "[GM] " : ""}${said}${input.text}`,
    data: {
      text: input.text,
      gm: input.gm,
      place,
      witnesses: w.holders,
      ...(hearing ?? {}),
    },
    changes,
    output: {
      event: ev,
      ...(input.gm || !partyFollows ? {} : { text: input.text }),
      gm: input.gm,
      place,
      witnesses: w.holders,
      session,
      ...(unwritten.length ? { unwritten } : {}),
      ...(hearing
        ? { inLanguage: hearing.language, languageName: hearing.languageName }
        : {}),
    },
  });
}
