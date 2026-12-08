### Fixed

- **The header's fields are refused as fact names.** `bardo set hollis name=Bob` (and `shown_as`, `id`, `at`, `bardo`) added a fact of that name beside the real one and changed nothing else; `bardo add --fact` and `learn --believes` took them too. All three now refuse, and say what to do. `set --unset` still removes such a fact from a campaign that has one.
