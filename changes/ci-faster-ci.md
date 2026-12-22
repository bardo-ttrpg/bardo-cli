### Changed

- CI splits the tests into shards and parallel jobs. A pull request plays the noninterference properties on Linux only; a push to `main` plays them on Windows too, and macOS plays them once a day in a workflow of its own that no release waits for.
