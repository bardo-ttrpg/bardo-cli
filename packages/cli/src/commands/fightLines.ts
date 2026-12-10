import { type FightView, withShownAs } from "@bardo/core";
export const fightLines = (v: FightStatusView) => {
  const sides = [...new Set(v.order.flatMap((c) => (c.side ? [c.side] : [])))];
  return [
    `Round ${v.round}${!v.current ? ": whoever had the turn has left; bardo fight turn passes it on" : v.current.shownAs === undefined ? `: ${v.current.name}'s turn` : `, turn: ${withShownAs(v.current.name, v.current.shownAs)}`}.`,
    `Order: ${v.order
      .map(
        (c) =>
          `${withShownAs(c.name, c.shownAs)}${c.init === null ? "" : ` (${c.init})`}${c.in ? "" : ` [out${"reason" in c && c.reason ? `: ${c.reason}` : ""}]`}`,
      )
      .join(", ")}`,
    ...(sides.length
      ? [
          `Sides: ${sides
            .map(
              (side) =>
                `${side}: ${v.order
                  .filter((c) => c.side === side)
                  .map(
                    (c) =>
                      `${withShownAs(c.name, c.shownAs)}${c.in ? "" : " [out]"}`,
                  )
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
  }[];
};
