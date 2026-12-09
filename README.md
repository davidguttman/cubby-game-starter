# Cubby game starter

A small, finished Cubby Arcade game to start yours from. It already does the parts every Cubby game
needs and agents most often get wrong: input as press and release, pause and quit, one save per player
with upgrades, the version on the title screen, sound effects made from tuned instruments, password links,
a scripted player, and a release build that makes the files and the feed Cubby installs from.

The sample game, Lantern Path, lights three lanterns along a path. It is there to be replaced: keep the
structure, change the game.

Read the [Cubby game-author guide](https://play.cubbyarcade.com/docs/game-authoring.md) first,
especially "Make it look, sound and play good". This README is how to carry it out in this repo.

## Start

You need Node 24+ and Python 3.11+. There is nothing to install: the kit has no dependencies.

```
node --test                      every check: the kit's contract tests (kit/tests/) and the game's (tests/)
python3 -m http.server 8000      then open http://localhost:8000/ (keys: arrows, Z = A, X = B, Enter = Start)
```

1. Put your game's id, title and canvas in `game.toml`, then run `node tools/setup.mjs`. The id is
   permanent: lowercase letters, digits and dashes, and not one already in Cubby's own store.
2. Fill in `DESIGN.md` before writing code: the named game you start from, the approved mocks, the controls,
   the rules, the skill ladder. Code does not start until every line is filled.
3. Replace the sample's rules, view, content, pictures and sounds (below). Keep `node --test` green.

## Where things are

| Path | What it is |
|---|---|
| `src/game.js` | The rules. Draws nothing, plays nothing: changes state, asks for sounds by name, announces events. |
| `src/draw.js` | The view. Paints a frame from the state, only with pictures from `art/`. |
| `src/content.js` | All content (levels, rounds, creatures) as one list with a fixed shape. |
| `src/sounds.js` | The music's key, every effect (an instrument and its notes, or a file) and every music track. |
| `src/passwords.js` | Words that open the game at a given point: `index.html#two`. |
| `src/art.js`, `art/` | The pictures and how each was made (below). |
| `tests/` | The game's own tests, the scripted player (`tests/player.js`) and old saves (`tests/saves/`). |
| `kit/` | The shared runtime, the connections to the browser and to Cubby, and the contract tests. **Never edit it**: `kit/tests/drift.test.js` fails if a byte changes. |
| `index.html`, `play.html` | The browser page (inside the Cubby Buddy shell) and the page Cubby runs. Written by `tools/setup.mjs`. |
| `hosting.toml` | What your static host must be set to: the build command, the publish folder, the header rules. |
| `VERSION` | The release version. Keep `VERSION` in `src/game.js` equal to it (a test checks). |

## Pictures

Every picture comes from an image model, with a recipe in `art/recipes/` that says how to make it again:
its prompt and the model. `art/style/style.txt` is one style line added to every prompt so the pictures stay
alike. Pass your first approved picture as a reference image when you make the rest.

- **Full-screen pictures** (title, backgrounds, cover): a recipe with `out`, `width` and `height`. Generate it,
  shrink it to that size, save it at `out`, and name it in `PICTURES` in `src/art.js`.
- **Sprites**: ask for a sheet of them on a flat, plain background in an even grid, one per cell, with space
  between. Save it in `art/src/`, name the cells in its recipe (`names`, `cols`, `rows`, `height` in game
  pixels), then run
  `uv run --with pillow --with numpy --with scipy python tools/cut.py . lanterns pause`
  (or `pip install pillow numpy scipy` and `python3 tools/cut.py . lanterns pause`).
  It shrinks each sprite to its height with a clean outline and packs `art/atlas.png` and `art/atlas.js`.
- **The pause menu** draws the sprites named `pause-play` and `pause-exit`. Make your own.
- **The title** is your own lettering of the game's name, in the picture. The kit draws the version over it.
- `art/cover.png` is the store cover: 4:3, 1440 by 1080, the game's name inside the middle two thirds.

Frame big and close. Look at every sprite at game size before you use it. The art tests fail on a sprite
sliced flat along a side, a sprite left with its background colour, and a picture with no recipe.

## Sound

- Effects are struck instruments tuned to the game's key: `SOUNDS` in `src/sounds.js`, with `marimba`,
  `xylophone`, `glock`, `kalimba`, `block` or `shaker`, in scale degrees. Keep them few and soft, and only
  where something happens.
- Music is always a file (for example `audio/title.ogg`, looping) in `TRACKS`: generated or licensed, never
  notes in code. The sample ships without music; your game should not. One track per area, changing rarely.
- To check sound without speakers, open `index.html?bot&capture`: the scripted player plays to the end while
  picture and sound are recorded. `await kitCapture.stop()` in the page returns the webm as base64, and
  `botReport` says what played. Measure it, and give your user the clip.

## Checks

- `node --test` runs everything that needs no browser: the rules from every password to the end, a player who
  never presses anything, saves from every older version, the version on the title, the art and sound tables,
  and no tells (nothing seen or heard gives away the answer).
- `index.html?bot` plays the real page at real speed and leaves `window.botReport` (finished, errors, frame
  rate, sounds). `?reset` clears the save, `?silent` mutes, `?seed=N` fixes chance, `#word` jumps.
- Then play it yourself in a real browser and look at every screen beside your approved mock.

## Release and publish

```
python3 kit/tools/release.py prepare    freeze VERSION into releases/<version>/ (needs art/cover.png and art/trailer.webm)
python3 kit/tools/release.py build      dist/site: the page, every release, /arcade/manifest.json and /feed.json
```

- Raise `VERSION` (and the constant in `src/game.js`) for every release. A released version never changes:
  `build` refuses changed bytes with no new version. Commit `releases/`.
- `art/trailer.webm` is the store's attract video: 4:3 (640 by 480), 25 to 40 seconds of real play with the
  music under it, ending on the title. `trailer.json` is the sample's shot list: a hook (the core action, about
  4 s), the same action a few more times, one shot per new place or surprise, the best moment short of the
  ending, then the title. Cuts of about 4 s, never two in a row from the same place. Record each shot from its
  password with `index.html?bot&capture#word`, or drive the page yourself while capturing.
- Serve `dist/site` from any static HTTPS host with the header rules in `hosting.toml`; the store cannot install
  the game without them. Put your address in `hostnames` there: it becomes the feed's address.
- **GitHub Pages** works with no setup beyond one switch: Settings → Pages → Source: GitHub Actions. Then
  `.github/workflows/pages.yml` builds and publishes on every push once `releases/` exists, and the address is
  `you.github.io/your-repo`. Pages can't take custom headers, but its defaults are enough for Cubby; a new
  release can take up to 10 minutes to show.
- The feed must answer 200 with the JSON directly. Cubby doesn't follow redirects, so use the exact address.
- Prove the host serves this release, byte for byte, before you hand over the feed:
  `python3 kit/tools/publish.py verify --base-url https://<your address>/ --wait 300`. It checks every file's
  size and hash, the feed, and the headers the store needs.
- `https://<your address>/feed.json` is the game's feed. Give that URL to your user: on their Cubby they add
  it under **Game feeds** for a player, and the game appears in that player's store.

Every push runs the tests and the release refusals in CI (`.github/workflows/test.yml`).

Messages inside `kit/` name the commands of the tool it comes from: for `kit install` run
`node tools/setup.mjs`, and for `kit art cut` run `tools/cut.py`.

## License

MIT (see `LICENSE`). The sample's art, music and name are examples: replace them with your own.
