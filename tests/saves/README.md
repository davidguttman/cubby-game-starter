One saved game from every older save version: `v1.json`, `v2.json` and so on, each a save exactly as
that version wrote it. The kit's tests load every file here through the game's loader, and fail if a
version below `SAVE_VERSION` has no file.
