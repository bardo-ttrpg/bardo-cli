import { MODULES } from "@bardo/core";

/** What --gm means on a command, if it takes one; and whether it takes --gm-reply. */
export type Flags = {
  readonly gm: "secret" | "view" | "required" | null;
  readonly reply: boolean;
};
const SECRET = { gm: "secret", reply: false } as const;
const SECRET_REPLY = { gm: "secret", reply: true } as const;
const VIEW = { gm: "view", reply: false } as const;
/** A GM command: it refuses without --gm, and its reply is the GM view. */
const GM_ONLY = { gm: "required", reply: false } as const;
const REPLY = { gm: null, reply: true } as const;
const NONE = { gm: null, reply: false } as const;

export const GM_FLAGS: Readonly<Record<string, Flags>> = {
  // read-only views: --gm is the GM's view
  "": NONE,
  brief: VIEW,
  search: VIEW,
  session: VIEW,
  "session draft": VIEW,
  quest: VIEW,
  "quest list": VIEW,
  "quest show": VIEW,
  thread: VIEW,
  "thread list": VIEW,
  "thread show": VIEW,
  clue: VIEW,
  "clue list": VIEW,
  scene: VIEW,
  "rules list": NONE,
  "rules show": VIEW,
  table: VIEW,
  "table list": VIEW,
  "table show": VIEW,
  fight: VIEW,
  name: VIEW,
  lang: VIEW,
  check: VIEW,
  history: VIEW,
  world: VIEW,
  time: NONE,
  // changes whose --gm makes them the GM's secret
  "quest clue": SECRET,
  "thread add": SECRET,
  "clue add": SECRET,
  "table add": SECRET,
  oracle: SECRET,
  // M14: an encounter roll by no one is the GM's open dice; --gm-reply is its GM view
  encounter: VIEW,
  "encounter add": SECRET,
  "encounter roll": SECRET_REPLY,
  // an NPC's downtime is the GM's by itself; a party character's has no secret form
  downtime: REPLY,
  // a puzzle's solution is always the GM's; --gm keeps a whole puzzle back until reveal
  puzzle: VIEW,
  "puzzle list": VIEW,
  "puzzle show": VIEW,
  "puzzle add": SECRET,
  "puzzle reveal": REPLY,
  "puzzle hint": NONE,
  "puzzle hint add": SECRET_REPLY,
  "puzzle attempt": SECRET_REPLY,
  "puzzle solve": SECRET_REPLY,
  "time schedule": SECRET,
  roll: SECRET_REPLY,
  "table roll": SECRET_REPLY,
  set: SECRET_REPLY,
  // M11: a profile is the GM's: --gm shows an NPC's. A profile has no secret form, so on a change
  // --gm is refused with the M10b hint, and --gm-reply is the GM's reply
  profile: { gm: "view", reply: true },
  // M11: a bond's --gm is a secret change; without an attitude, bond shows bonds and --gm is the
  // GM's view of them
  bond: SECRET_REPLY,
  faction: VIEW,
  "faction show": VIEW,
  "faction join": SECRET_REPLY,
  "faction leave": SECRET_REPLY,
  // M11: progress clocks: --gm makes a GM clock, or a tick nobody sees; a GM clock is ticked and removed with it
  clock: VIEW,
  "clock show": VIEW,
  "clock add": SECRET,
  "clock tick": SECRET_REPLY,
  "clock remove": SECRET,
  record: SECRET_REPLY,
  // changes with no secret form: --gm is not accepted, --gm-reply is the GM's full reply
  "time advance": REPLY,
  move: REPLY,
  travel: REPLY,
  "fight start": REPLY,
  "fight turn": REPLY,
  "fight join": REPLY,
  "fight leave": REPLY,
  "fight end": REPLY,
  counter: REPLY,
  condition: REPLY,
  give: REPLY,
  learn: REPLY,
  tell: REPLY,
  distrust: REPLY,
  undo: GM_ONLY,
  vet: GM_ONLY,
  // the GM's authoring and the campaign's setup: replies echo only what the GM typed
  init: NONE,
  play: NONE,
  setup: NONE,
  "setup answer": NONE,
  "setup ask": NONE,
  "setup done": NONE,
  "session start": NONE,
  "session end": NONE,
  module: NONE,
  // --gm-reply adds what the switch leaves stale or stranded, which may be hidden things
  "module on": REPLY,
  "module off": REPLY,
  guide: NONE,
  "quest add": NONE,
  "quest step": NONE,
  "quest deadline": NONE,
  "quest close": NONE,
  "thread close": NONE,
  "thread reopen": NONE,
  "clue found": NONE,
  // M11: add faction --gm, a faction the party has not heard of
  add: SECRET,
  rules: NONE,
  "rules add": NONE,
  "rules put": NONE,
  "rules approve": NONE,
  "fight settings": NONE,
  "world seed": NONE,
  "world pack": NONE,
  "world pack use": NONE,
  "world routine": NONE,
  "world npc": NONE,
  // M12: the limits and the safety stop are the table's: public, with no secret form
  limits: NONE,
  "limits add": NONE,
  "limits remove": NONE,
  pause: NONE,
  resume: NONE,
  // M12: experience is a counter change, and an advance changes counters and facts: no secret
  // form, and --gm-reply is the GM's whole reply
  xp: REPLY,
  advance: REPLY,
  // M13: equipment has no secret form; a thing's history is a view
  equip: REPLY,
  unequip: REPLY,
  thing: VIEW,
  // M13: the items module: an item rolled with --gm is the GM's secret
  item: NONE,
  "item roll": SECRET_REPLY,
  // M13: the economy module: purses are counters, with no secret form; the views take --gm
  purse: VIEW,
  pay: REPLY,
  buy: REPLY,
  sell: REPLY,
  market: VIEW,
  // M14: an exit's --gm makes a hidden way; a discovery and a change of the weather have no secret
  // form (whoever stands there sees them); hide is the GM's secret by itself; route, weather and
  // map are read-only views
  exit: SECRET_REPLY,
  discover: REPLY,
  hide: NONE,
  route: VIEW,
  weather: VIEW,
  "weather set": REPLY,
  map: VIEW,
  // M12: a party character made by rule: the party's, with no secret form
  create: NONE,
  // M12: the players module is the table's: nothing in it is secret
  player: NONE,
  "player add": NONE,
  "player remove": NONE,
  spotlight: NONE,
  handout: NONE,
  // M16: the world's ticks are the GM's. tick previews and world log lists them, both --gm views
  // only; an overrule is seen by nobody, so --gm-reply is its GM reply and it has no --gm
  tick: VIEW,
  "world log": VIEW,
  overrule: REPLY,
};

const moduleOf = (key: string) => {
  const words = key.split(" ");
  for (let n = words.length; n > 0; n--) {
    const owner = MODULES.find((m) =>
      m.commands.includes(words.slice(0, n).join(" ")),
    );
    if (owner) return owner.id;
  }
  return "core";
};

/** The changes that take the flag, for the modules that are on (the core's alone with none). */
export const changesTaking = (
  flag: "secret" | "reply",
  on: (module: string) => boolean,
  only?: readonly string[],
) =>
  Object.entries(GM_FLAGS)
    .filter(([, f]) => (flag === "secret" ? f.gm === "secret" : f.reply))
    .map(([key]) => key)
    .filter((key) => only === undefined || only.includes(key))
    .filter((key) => {
      const owner = moduleOf(key);
      return owner === "core" || on(owner);
    })
    .map((key) => `\`${key}\``)
    .join(", ");
