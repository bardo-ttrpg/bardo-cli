/**
 * English function words: articles, pronouns, prepositions, conjunctions, auxiliaries and the
 * like, which carry no content whatever the GM's notes say, and the pieces contractions and
 * possessives leave (bell's: bell, s). Every other word is a content word. A short list, not a
 * dictionary: where a word comes from does the rest.
 */
export const STOP: ReadonlySet<string> = new Set(
  `a an the this that these those some any each every no not nor none all both either neither
  and or but so yet if then than because though although while whereas unless until as
  of in on at by for with from to into onto upon over under above below about against
  among between through during before after since without within along across around
  behind beyond near off out up down via per
  i me my mine myself we us our ours ourselves you your yours yourself yourselves
  he him his himself she her hers herself it its itself they them their theirs themselves
  who whom whose which what whatever whoever where when why how there here
  is are was were be been being am do does did doing done have has had having
  will would shall should can could may might must ought
  yes also too very just only even such own same other another
  s t d ll re ve m o`
    .split(/\s+/)
    .filter(Boolean),
);

/** What a player-facing text gives away. */
export interface RecapLeak {
  /** The runs and values only the GM's texts hold, as the check read them. */
  readonly words: readonly string[];
  /** The names it gives of entities the party has not met. */
  readonly unmet: readonly string[];
  /** Whether it names a secret value or a name the party has not learned. */
  readonly hidden: boolean;
}
