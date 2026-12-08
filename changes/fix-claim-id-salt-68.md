### Security

- **A hidden teller's claim ids no longer carry a guessable hash.** The tag in `told.x<12 hex>.<hash>` is now an HMAC of the teller's id under a per-campaign secret kept in `.bardo/state.json`, so a player cannot hash candidate ids ("rook", "sister-ide") to confirm who told them something or link tellings by the same hidden person. Existing claim ids are never rewritten; distrust, a second telling and lookups match both the old and the new tag.
