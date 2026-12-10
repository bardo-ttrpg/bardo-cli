import type { Scalar } from "../entity/entityFile.ts";
import type { Entity } from "../world.ts";
import { HIDDEN, type Lens, redactKeys, secretFit } from "./lens.ts";

/**
 * A sheet's facts or counters as a player view reads them: none of the character's own secret
 * keys, a value too short to hide anywhere it stands hidden, the rest redacted.
 */
export const playerSheetValues = (
  me: Entity,
  entities: ReadonlyMap<string, Entity>,
  lens: Lens,
) => {
  const norm = (v: Scalar) => String(v).trim().normalize("NFC").toLowerCase();
  const short = new Set(
    [...entities.values()]
      .flatMap((e) => Object.values(e.header.secret))
      .filter((v) => secretFit(v) === "short")
      .map(norm),
  );
  return (o: Readonly<Record<string, Scalar>>) =>
    redactKeys(
      lens,
      Object.fromEntries(
        Object.entries(o)
          .filter(([k]) => !Object.hasOwn(me.header.secret, k))
          .map(([k, v]) => [
            k,
            typeof v !== "boolean" && short.has(norm(v))
              ? HIDDEN
              : lens.redactValue(v),
          ]),
      ),
    );
};
