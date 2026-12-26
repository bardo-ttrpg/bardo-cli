import type { Scalar } from "../../entity/entityFile.ts";
import type { ViewCount } from "../../fight/viewCount.ts";
import type { ModuleId } from "../../modules/modules.ts";
import type { Lens } from "../../views/lens.ts";
import type { EventLine } from "../events.ts";
import type { FactChange } from "../factChanges.ts";
import type { HeldChange } from "../heldChanges.ts";

/**
 * How an event kind stands while session zero is not finished:
 * - `build`: it builds the world, its rules and its story, or keeps the files sound, and runs;
 * - `creation`: it plays, except as character creation (its `creation` test says when);
 * - `play`: it plays, and waits for session zero.
 */
export type GateClass = "play" | "build" | "creation";

export type Data = Readonly<Record<string, unknown>>;

/** What a player view's summary of one event is decided from. */
export interface PlayerSummary<D> {
  readonly e: EventLine;
  readonly data: D;
  readonly lens: Lens;
  /** Whether the view is (or includes) this character. */
  readonly seen: (id: unknown) => boolean;
  /** Whether any of these characters is in the view. */
  readonly witnessed: (ids: unknown) => boolean;
  /** How the view shows another event (for undo, which shows the event it undid). */
  readonly shown: (seq: number | null) => string | null;
  /** The value the view believed a fact of `id` held before this event changed it (believedBefore). */
  readonly before: (id: string, c: FactChange) => Scalar | null;
  /**
   * Whether the view believed `holder` had `condition` just before this event (views/held.ts
   * knewBefore); of the end of a told time (`toldTo`, its learners), also that the time was its
   * latest news of it.
   */
  readonly knew: (
    holder: string,
    condition: string,
    toldTo?: readonly string[],
  ) => boolean;
  /**
   * Of a fight's event: the fight's rounds and turns as the view was shown them, up to this event
   * (fight/viewCount.ts); null when it was shown none of the fight.
   */
  readonly fightCount: () => ViewCount | null;
  /** What the player views believed a party character's counter held before this event; `truth` when they knew of no --gm change. */
  readonly counterBefore: (
    holder: string,
    counter: string,
    truth: number | null,
  ) => number | null;
}

/**
 * One kind of event: a command and, for a command with several, its action. It says what its
 * data holds, which module owns it, which files it may write, whether it waits for session
 * zero and what a player view's history shows of it. A module adds its events here and its
 * files to FILE_KINDS; what each viewer perceives of it is also decided per command in
 * sight/perceive.ts.
 */
export interface EventSpec<D = Data> {
  readonly command: string;
  /** The `action` its data names, or "*" for any action of the command not listed on its own. */
  readonly action: string;
  readonly module: ModuleId | "core";
  readonly gate: GateClass;
  /** For `creation`: whether this event is character creation for this party. */
  readonly creation?: (data: D, party: readonly string[]) => boolean;
  /** The file kinds (FILE_KINDS ids) it may write, or "*" for any file Bardo manages. */
  readonly writes: readonly string[] | "*";
  /** Its data, typed; null when a line's data is not of this kind (a hand-edited or damaged line). */
  readonly parse: (data: Data) => D | null;
  /**
   * The summary a player view sees, before redaction; null when the view does not see it. A
   * StandIn when the view perceives something of the event but not its cause.
   */
  readonly player: (s: PlayerSummary<D>) => string | StandIn | null;
  /**
   * The ids its data names (named.ts namedIn) that the view's line does not: the view comes to
   * know none of them from it. Default none.
   */
  readonly unnamed?: (s: PlayerSummary<D>) => readonly string[];
  /**
   * False for bookkeeping that is not something happening in the story (a roll, an undo, an
   * upgrade): a roll repeated across it still counts as a re-roll. Default true.
   */
  readonly story?: false;
  /**
   * How it stands to AGENTS.md, which the store writes again after an event that writes
   * bardo.json (it is never one of an event's files):
   * - `write`: `bardo guide --write`, which writes it whatever modules it names (`data.forced`
   *   over hand edits);
   * - `switch`: it switches modules on or off, so it refuses while AGENTS.md has hand edits that
   *   would leave the guide out of step, unless `data.force` (then the guide is written over
   *   them, keeping a copy);
   * - absent: the guide follows bardo.json, and hand edits leave it as it is with a warning.
   */
  readonly guide?: "write" | "switch";
  /** False for an event a format-1 campaign is not upgraded before (undo, the upgrade itself). Default true. */
  readonly upgradesFirst?: false;
  /**
   * The open facts it changed on the entity `data.id`, which `data.witnesses` saw: what the
   * belief rule for changed facts reads (factHistory).
   */
  readonly facts?: (data: Data) => readonly FactChange[];
  /** It takes its witnesses to places (`data.to`, `data.from`, `data.legs`): what the party has visited. */
  readonly visits?: true;
  /**
   * The entity it made out of an existing one (a part split off a stack), which starts with
   * everything known of its source: the fact history the belief rule reads, and a protection
   * that lifts as the source's does (retiredOf). Null when this event made none.
   */
  readonly derives?: (data: Data) => DerivedEntity | null;
  /**
   * The counters and conditions it changed, and who saw the conditions change: what the belief
   * rule for counters and conditions reads (views/held.ts).
   */
  readonly held?: (data: Data) => readonly HeldChange[];
  /**
   * A change by hand to a counter or a condition. One that puts back what a check's effect did
   * does not part the check from the same check rolled again: that is still a re-roll.
   */
  readonly handChange?: true;
  /** What the party members who arrived somewhere in it saw there (`data.met`, metOnArrival). */
  readonly meets?: true;
  /**
   * Its data was written before Bardo recorded who saw such an event (a counter naming no one
   * present, a move or a journey no one watching): a player view cannot tell whether a party
   * member saw it, so it parts two rolls in every view, as it did then, and shows in none.
   */
  readonly unrecorded?: (data: Data) => boolean;
  /**
   * The characters it names as acting (a roll's roller and opponent, who moved, a giver, a
   * teller): what the spotlight counts, of those its viewer perceived.
   */
  readonly actors?: (data: Data) => readonly string[];
}

/**
 * The line a player view shows for an event whose cause it does not perceive (a far fight's round
 * or an NPC's journey that ran the clock, someone seen leaving, a defeat by hand): every field is
 * built from what the view perceives alone, so it never carries the event's own command, kind or
 * ids. `names` are the entities the line names, all of which the view
 * perceives: what it may come to know of from the line.
 */
export interface StandIn {
  readonly command: string;
  readonly summary: string;
  readonly names: readonly string[];
}

/** An entity made out of another: `to` starts as a copy of `from`. */
export interface DerivedEntity {
  readonly from: string;
  readonly to: string;
}
