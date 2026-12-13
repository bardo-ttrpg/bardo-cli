### Fixed

- A party `clock tick` or `clock remove` of a GM-only clock (without `--gm`) is refused as a clock that does not exist and changes nothing; it no longer names the clock or its value, or deletes or moves it.
- A party reply and view no longer name a secret place the party has not found or stands in: a thread's `About`, and the home a `world routine` sets, read `[hidden]` until it is discovered.
- A refusal in the party's reply to `give`, `pay`, `equip`, `tell`, `learn`, `profile`, `bond`, `set`, `record` and `world routine` is the refusal of an id that names nothing, when it is about a bad amount, text, attitude, duration or currency, or a missing reason, and the id names an NPC, place or thing the party does not know of (a bad amount, a long reason and a bad attitude used to differ).
- A hidden name is hidden in its plain ASCII spelling too, for the Latin letters that do not decompose: `Bjorn` for `Bjørn`, `Lodz` for `Łódź`, `Aesir`, `Thor`, `Coeur` and the like.
