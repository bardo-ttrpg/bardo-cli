import type { CampaignConfig } from "./campaign/config.ts";
import type { EntityHeader } from "./entity/entityFile.ts";
import type { Claim } from "./knowledge/knowledge.ts";
import type { EngineState } from "./state.ts";

export interface Entity {
  readonly path: string;
  readonly header: EntityHeader;
  readonly body: string;
}

export interface Knowledge {
  readonly path: string;
  readonly holder: string;
  readonly text: string | null;
  readonly claims: readonly Claim[];
}

/**
 * The context a command decides in. `seq` is the number the new event will get. The three
 * times are three clocks, not one: `ts` is the wall-clock instant (ISO 8601, UTC) stamped on
 * the event, `today` is the wall-clock date at the player's computer (YYYY-MM-DD, local) that
 * names the session file, and `minute` is the in-world clock in minutes since the campaign began.
 */
export interface CommitContext {
  readonly seq: number;
  readonly ts: string;
  readonly today: string;
  readonly minute: number;
  readonly state?: EngineState;
  /**
   * The campaign's secret (hex), which the party never sees: what hides a hidden teller's id in
   * the ids of the claims it told. The CLI makes it the first time something asks and keeps it
   * in the GM-only `.bardo/state.json`; core never makes one.
   */
  readonly secret?: () => string;
}

/**
 * The salt the ids of what an event makes are hashed under (the campaign's secret). The CLI always
 * supplies it; a context without one is a defect, never an unsalted id.
 */
export const saltOf = (ctx: CommitContext): string => {
  if (ctx.secret === undefined)
    throw new Error("The commit context holds no campaign secret.");
  return ctx.secret();
};

export type { CampaignConfig };
