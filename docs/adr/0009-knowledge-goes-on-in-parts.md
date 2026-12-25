# A character's knowledge goes on in more files

**Status: accepted** (24 December 2026).

A knowledge file held at most 400 claims (48 KB). About 90 long records filled one. After that `record`, `tell`, `learn` and `set` refused, and time passed without the witness learning. Nothing freed room: a forgotten claim stays in its file.

## Decision

A holder's claims live in `knowledge/<id>.md` and, once that fills, in `<id>.2.md`, `<id>.3.md` and so on. Ids hold no dot, so no part is another holder's file.

- A part takes new claims up to 400 claims or 44 KB. The most a part may be is 64 KB, which leaves a full part room to mark claims forgotten or distrusted where they lie.
- A claim never moves. Parts are never removed (only `undo` takes back the part its own event made). A full file from an earlier Bardo stays byte for byte until one of its claims changes.
- Core sees one list of claims per holder and writes it as one text. The store lays it out in parts inside the commit (`splitKnowledge`), so the journal, undo images, hashes and hand-edit detection work on real files.
- `bardo.json` moves to format 3 in the same event as the first write a format-2 Bardo could not read whole. An older Bardo then refuses the campaign instead of reading only the first part. Campaigns that never fill a file stay format 2.

## Not chosen

- Raising the caps: it only delays, and every command would rewrite one growing file.
- Dropping forgotten or old claims: it loses memory.
- One append-only log of claims: a new format for every campaign, for a problem only long ones have.

## Cost

Every command still reads all of the party's and the witnesses' claims, so time grows with them. A commit rewrites only the parts that change.
