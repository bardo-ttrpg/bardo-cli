### Fixed

- Party views read past a GM-only file that cannot be read: `history`, `brief`, `time`, `map` and the changes that do not use it give the output they give without that file, and a change that names it refuses as it does for an id that names nothing. The GM's views and `check --gm` name it, and `brief --gm` and `scene --gm` print a line for it. A file the party may see that cannot be read still refuses.
