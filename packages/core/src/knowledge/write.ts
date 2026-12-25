import { type Refusal, refuse } from "../errors.ts";
import type { FileWrite } from "../plan.ts";
import { utf8Length } from "../text.ts";
import type { Knowledge } from "../world.ts";
import {
  type Claim,
  KNOWLEDGE_PART_BYTES,
  knowledgePath,
  MAX_CLAIMS_PER_HOLDER,
  parseKnowledge,
  serializeKnowledge,
  validateClaim,
} from "./knowledge.ts";

/**
 * Adds claims to what one holder knows. The write holds all of it, as one file: the store lays
 * it out in parts (splitKnowledge) as it commits.
 */
export function knowledgeWrite(
  k: Knowledge,
  added: readonly Claim[],
): FileWrite | Refusal {
  if (added.some((c) => validateClaim(c).length > 0))
    return refuse("BAD_TEXT", "That cannot be stored as a claim.");
  return {
    path: knowledgePath(k.holder),
    content: serializeKnowledge(k.holder, [...k.claims, ...added]),
  };
}

export interface KnowledgePart {
  readonly part: number;
  readonly content: string;
}

/**
 * The parts to write so that `holder`'s files, `disk` (part 1 first), hold what `content` holds.
 * A claim stays in the part it is in, a new one goes to the last part with room, and no part is
 * removed. When nothing differs, the last part is written as it is, so the event lists it.
 */
export function splitKnowledge(
  holder: string,
  content: string,
  disk: readonly string[],
): readonly KnowledgePart[] {
  if (disk.length <= 1 && utf8Length(content) <= KNOWLEDGE_PART_BYTES) {
    const k = parseKnowledge(content, true);
    if (!k.ok || k.claims.length <= MAX_CLAIMS_PER_HOLDER)
      return [{ part: 1, content }];
  }
  const all = parseKnowledge(content, true);
  // the write's own validation names what is wrong with it
  if (!all.ok) return [{ part: 1, content }];
  const on = disk.map((text) => {
    const k = parseKnowledge(text, true);
    return k.ok ? k.claims : [];
  });
  const home = new Map(
    on.flatMap((cs, i) => cs.map((c) => [c.id, i] as const)),
  );
  const parts: Claim[][] = on.map(() => []);
  const added: Claim[] = [];
  for (const c of all.claims) {
    const i = home.get(c.id);
    if (i === undefined) added.push(c);
    else parts[i]?.push(c);
  }
  if (parts.length === 0) parts.push([]);
  for (const c of added) {
    const last = parts.at(-1) ?? [];
    if (
      last.length > 0 &&
      (last.length >= MAX_CLAIMS_PER_HOLDER ||
        utf8Length(serializeKnowledge(holder, [...last, c])) >
          KNOWLEDGE_PART_BYTES)
    )
      parts.push([c]);
    else last.push(c);
  }
  const changed = parts.flatMap((claims, i) => {
    const text = serializeKnowledge(holder, claims);
    const before = on[i];
    return before !== undefined && serializeKnowledge(holder, before) === text
      ? []
      : [{ part: i + 1, content: text }];
  });
  return changed.length
    ? changed
    : [{ part: disk.length, content: disk.at(-1) ?? content }];
}
