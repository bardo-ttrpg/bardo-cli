### Fixed

- **`bardo set` refuses the header's fields as fact names.** `bardo set hollis name=Bob` (and `shown_as`, `id`, `at`, `bardo`) added a public fact of that name beside the real one and changed nothing else; it is now refused, with what to do instead. `--unset` still removes such a fact from a campaign that has one.
