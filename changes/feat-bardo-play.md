### Added

- `bardo play [--agent opencode|claude|codex]`: play through Bardo instead of the agent's own chat. Bardo runs the agent one turn at a time, checks each reply with the same check as `bardo vet` before printing it, and sends a flagged reply back to be rewritten (up to `--max-rewrites`, 3 by default) before showing a short notice instead. The player never sees a flagged draft. Without `--agent` it uses the only agent installed. Chatting with the agent directly works as before.
