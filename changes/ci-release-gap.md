### Fixed

- CI on a push to `main` runs the tests for everything changed since the last green run, not only since the last push, so a documentation push can no longer pass over a failed run and let it be released.
