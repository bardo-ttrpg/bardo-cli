### Fixed

- The note the MCP server puts before the guide now names every file the guide asks an agent to edit by hand (`rules/world/pack.json`, `rules/world/calendar.md`, files in `tables/`), so a chat-app model asks the player for those edits too. A test collects the files the guide asks to write or edit and fails when the note leaves one out.
