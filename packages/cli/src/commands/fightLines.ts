import {
  type CampaignConfig,
  combatSettings,
  defaultEngine,
  type FightView,
  fightSeenBy,
  isModuleOn,
  parseEngine,
  standingAt,
  type Warning,
} from "@bardo/core";
import { Effect } from "effect";
import type { Store } from "../store.ts";
import { calendarOf } from "./shared.ts";
export const fightLines = (v: FightStatusView) => {
  const zones = [
    ...new Set(v.order.flatMap((c) => (c.zone && c.in ? [c.zone] : []))),
  ];
  const sides = [...new Set(v.order.flatMap((c) => (c.side ? [c.side] : [])))];
  return [
    `Round ${v.round}${!v.current ? ": whoever had the turn has left; bardo fight turn passes it on" : `: ${v.current.name}'s turn`}.`,
    `Order: ${v.order
      .map(
        (c) =>
          `${c.name}${c.init === null ? "" : ` (${c.init})`}${c.in ? "" : ` [out${"reason" in c && c.reason ? `: ${c.reason}` : ""}]`}`,
      )
      .join(", ")}`,
    ...(sides.length
      ? [
          `Sides: ${sides
            .map(
              (side) =>
                `${side}: ${v.order
                  .filter((c) => c.side === side)
                  .map((c) => `${c.name}${c.in ? "" : " [out]"}`)
                  .join(", ")}`,
            )
            .join("; ")}`,
        ]
      : []),
    ...(zones.length
      ? [
          `Zones: ${zones
            .map(
              (zone) =>
                `${zone}: ${v.order
                  .filter((c) => c.zone === zone && c.in)
                  .map((c) => c.name)
                  .join(", ")}`,
            )
            .join("; ")}`,
        ]
      : []),
    ...(v.standing
      ? [
          `Only ${v.standing} is still standing: end the fight with bardo fight end when the story agrees.`,
        ]
      : []),
  ];
};

/** What fightLines reads of a fight: the GM's FightView, or a player view's (playerFight). */
export type FightStatusView = Pick<
  FightView,
  "round" | "current" | "standing"
> & {
  readonly order: readonly {
    readonly id?: string | undefined;
    readonly name: string;
    readonly shownAs?: string;
    readonly init: number | string | null;
    readonly in: boolean;
    readonly reason?: string | null;
    readonly side?: string;
    /** From a zone-<name> condition. */
    readonly zone?: string;
  }[];
};

/** Who to check for being down after a change, and whether its value reached 0 as the view saw it (null: not the view's to see). */
export type MaybeDown = readonly {
  readonly id: string;
  readonly atZero: boolean | null;
}[];

/**
 * NO_DEFEAT_RULE: a combatant may be down and no rule takes them out. A value the view may not
 * see (an NPC's) warns whatever it is, so the warning tells nothing.
 */
export const noDefeatRule = (
  store: Store,
  config: CampaignConfig,
  gm: boolean,
  who: MaybeDown,
) =>
  Effect.gen(function* () {
    if (!isModuleOn(config, "combat") || combatSettings(config).defeat)
      return [];
    const engine = parseEngine(yield* store.state) ?? defaultEngine;
    const fight = engine.fight;
    if (!fight) return [];
    if (!gm) {
      const { map } = yield* store.entities;
      const { calendar } = yield* calendarOf(store);
      const standing = standingAt(map, calendar, engine.clock);
      if (!fightSeenBy(config.party, fight, standing, config.party)) return [];
    }
    const down = who.filter(
      (w) =>
        w.atZero !== false && fight.order.some((c) => c.id === w.id && !c.left),
    );
    return down.length === 0
      ? []
      : [
          {
            code: "NO_DEFEAT_RULE",
            message: `No defeat rule is set, so Bardo takes nobody out of the fight: if ${down.map((w) => w.id).join(" or ")} is down, run bardo fight leave <id> --reason "<why>". Set the rule with the player: bardo fight settings --defeat "hp<=0".`,
          } satisfies Warning,
        ];
  });
