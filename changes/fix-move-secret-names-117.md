### Fixed

- **No reply to an NPC's `move` or `travel` names a secret place the party has not found.** "Hollis is already at The Sunken Vault", "No route … to The Sunken Vault" and an untimed leg to one now refuse as an id nothing has. Where an NPC starts in such a place or passes through it, the reply says "a place the party has not found", gives no file path, and leaves out the warning about an untimed exit. `--gm-reply` still gives the whole reply.
- **A party character standing in a secret place counts as the party knowing it.** Another party character sent there got "No place has the id …" while the scene showed the place; the refusal is now `HIDDEN_WAY` and names who has not found it.
