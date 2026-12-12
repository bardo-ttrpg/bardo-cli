### Changed

- **The id grammar, `isPerson` and the whole-number readers are each written once.** Core's `campaign/path.ts` holds the id pattern (`isIdShape`, `isValidId` and the `ID_SOURCE` that other patterns embed); a test fails when a copy of it appears elsewhere. `isPerson` is one function, and `isNat` and `parseNat` in `guards.ts` replace seven private `nat` helpers. A calendar file whose number runs to 10 to 15 digits is now reported as `INVALID_CALENDAR` (the calendar's own limits refuse it) instead of `BAD_RECORD` or `BAD_FIELD`.
