### Fixed

- The `Undid event N: ...` line `bardo undo` leaves in `bardo history` and `bardo search` names the undone event by the view's own count, as the rest of a player view does, so a GM-only event before it no longer shifts the number (#96). The `Recorded (event N).` and `Done (event N).` fallbacks, shown when a command's output fails or the party view cannot be built, name no event number to a player. The GM's replies keep the campaign's numbers.
