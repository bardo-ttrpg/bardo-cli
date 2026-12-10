import { isRecord } from "../guards.ts";
import { fightSpecs } from "./specs/combat.ts";
import {
  addSpec,
  advanceSpec,
  bondSpec,
  conditionSpec,
  counterSpec,
  createSpecs,
  equipSpecs,
  exitSpec,
  giveSpec,
  profileSpec,
  setSpec,
} from "./specs/coreEntities.ts";
import { rollSpec, tableSpecs } from "./specs/coreRolls.ts";
import {
  guideSpecs,
  initSpec,
  limitsSpecs,
  moduleSpecs,
  pauseSpecs,
  repairSpecs,
  rulesSpecs,
  sessionSpecs,
  setupSpecs,
  undoSpec,
  upgradeSpec,
} from "./specs/coreSession.ts";
import {
  clockSpecs,
  clueSpecs,
  questSpecs,
  threadSpecs,
} from "./specs/coreStory.ts";
import {
  distrustSpec,
  learnSpec,
  recordSpec,
  tellSpec,
} from "./specs/coreTelling.ts";
import { moveSpecs, timeSpecs } from "./specs/coreTime.ts";
import { downtimeSpec } from "./specs/downtime.ts";
import { paySpec, tradeSpecs } from "./specs/economy.ts";
import { discoverSpec, hideSpec, weatherSpec } from "./specs/exploration.ts";
import { factionSpecs } from "./specs/factions.ts";
import { itemSpecs } from "./specs/items.ts";
import { oracleSpec } from "./specs/oracle.ts";
import { handoutSpec, playerSpecs } from "./specs/players.ts";
import { puzzleSpecs } from "./specs/puzzles.ts";
import { overruleSpec } from "./specs/simulation.ts";
import type { Data, EventSpec } from "./specs/types.ts";
import { worldSpecs } from "./specs/world.ts";

export type {
  DerivedEntity,
  EventSpec,
  GateClass,
  PlayerSummary,
  StandIn,
} from "./specs/types.ts";

export const EVENT_SPECS: readonly EventSpec[] = [
  initSpec,
  upgradeSpec,
  ...guideSpecs,
  ...moduleSpecs,
  ...setupSpecs,
  ...playerSpecs,
  handoutSpec,
  ...limitsSpecs,
  ...pauseSpecs,
  ...questSpecs,
  ...threadSpecs,
  ...clueSpecs,
  exitSpec,
  hideSpec,
  discoverSpec,
  weatherSpec,
  addSpec,
  ...rulesSpecs,
  ...worldSpecs,
  ...moveSpecs,
  ...timeSpecs,
  ...fightSpecs,
  counterSpec,
  conditionSpec,
  ...createSpecs,
  ...puzzleSpecs,
  overruleSpec,
  downtimeSpec,
  advanceSpec,
  setSpec,
  bondSpec,
  ...factionSpecs,
  ...clockSpecs,
  profileSpec,
  giveSpec,
  ...equipSpecs,
  ...itemSpecs,
  paySpec,
  ...tradeSpecs,
  recordSpec,
  learnSpec,
  ...sessionSpecs,
  tellSpec,
  distrustSpec,
  rollSpec,
  ...tableSpecs,
  oracleSpec,
  undoSpec,
  ...repairSpecs,
];

const BY_KEY = new Map(EVENT_SPECS.map((k) => [`${k.command}/${k.action}`, k]));

/** The kind of an event: its command and action, else its command's "*"; null for a command Bardo does not know. */
export function eventSpecOf(e: {
  readonly command: string;
  readonly data: Data;
}): EventSpec | null {
  const action = isRecord(e.data) ? e.data.action : undefined;
  return (
    (typeof action === "string"
      ? BY_KEY.get(`${e.command}/${action}`)
      : undefined) ??
    BY_KEY.get(`${e.command}/*`) ??
    null
  );
}

/** Whether an event of this kind may write a file of this file kind. */
export const specWrites = (k: EventSpec, fileKind: string | null) =>
  k.writes === "*" || (fileKind !== null && k.writes.includes(fileKind));

/** Whether an event is something happening in the story, between which a repeated roll is new. */
export const isStoryEvent = (e: {
  readonly command: string;
  readonly data: Data;
}) => eventSpecOf(e)?.story !== false;
