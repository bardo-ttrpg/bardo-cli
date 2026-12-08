### Fixed

- **A creation or advancement rule cannot name a header field as a stat, a counter or a starting fact.** A rule file with a stat, counter or start fact called `name`, `shown_as`, `id`, `at` or `bardo` wrote a fact of that name beside the real one; such a rule is now refused (`BAD_STAT`, `BAD_START`, `BAD_GAIN` or `BAD_COUNTER`), as `bardo set` and `bardo add` already refuse the name.
