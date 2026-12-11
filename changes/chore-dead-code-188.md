### Changed

- **Dead code removed, and a test now finds new dead exports.** The second dice parser (`parseDice`) that only tests called is gone, with `keptFaces`, `mentionsBardo`, `validateDna`, `moduleOfCommand`, `adjacent`, 24 no-op `Claim[]` casts and a duplicate `splitId` export. `invariants-unused-exports.test.ts` fails when an export under `packages/*/src` is named nowhere outside the tests, unless it is listed with the test that needs it.
