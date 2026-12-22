---
name: changelog-note
description: Write the change note for a bardo-cli pull request, or correct a wrong line in CHANGELOG.md's Unreleased section. Use for any change a player or contributor would notice.
---

# Change notes

## A new note

1. Name the file `changes/<branch>.md`, with each `/` in the branch name turned into `-`.
2. Under a Keep a Changelog heading (`### Added`, `### Changed`, `### Fixed`, ...), write one `- ` line per change.
3. Never add lines to `CHANGELOG.md`: `pnpm changelog` folds the notes in at release time, and CI's `changelog-guard.ts` fails a pull request that edits it.

## Correcting `CHANGELOG.md`

The one allowed edit: a line already under `## [Unreleased]` that your change makes wrong.

1. Fix that line in place, adding no more lines than you remove. New lines still go in the note.
2. Add `CHANGELOG-CORRECTION: <what was wrong>` to the pull request's description.
