import { type Refusal, refuse } from "../errors.ts";
import type { FileWrite } from "../plan.ts";
import { utf8Length } from "../text.ts";
import type { Knowledge } from "../world.ts";
import {
  type Claim,
  knowledgePath,
  MAX_CLAIMS_PER_HOLDER,
  MAX_KNOWLEDGE_FILE_BYTES,
  serializeKnowledge,
  validateClaim,
} from "./knowledge.ts";

/** Adds claims to one holder's knowledge file, within the caps. */
export function knowledgeWrite(
  k: Knowledge,
  added: readonly Claim[],
): FileWrite | Refusal {
  if (added.some((c) => validateClaim(c).length > 0))
    return refuse("BAD_TEXT", "That cannot be stored as a claim.");
  const claims = [...k.claims, ...added];
  if (claims.length > MAX_CLAIMS_PER_HOLDER)
    return refuse(
      "TOO_MANY_CLAIMS",
      `${k.holder} already holds ${k.claims.length} claims.`,
    );
  const content = serializeKnowledge(k.holder, claims);
  if (utf8Length(content) > MAX_KNOWLEDGE_FILE_BYTES)
    return refuse(
      "TOO_MANY_CLAIMS",
      `${k.holder}'s knowledge file would pass 48 KB.`,
    );
  return { path: knowledgePath(k.holder), content };
}
