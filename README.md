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

You need Node 24+ and Python 3.11+ to run, test and package the game. The SDK is
already in `kit/`. No separate Kit checkout, CLI, package install or account is required.

```
node --test                      every check: the kit's contract tests (kit/tests/) and the game's (tests/)
python3 -m http.server 8000 --bind 127.0.0.1    open http://127.0.0.1:8000/ (arrows, Z = A, X = B, Enter = Start)
```

1. **New game only:** use this repository as a template. In your fresh copy, leave out
   `releases/` or move that folder outside the new project after confirming it contains
   only Lantern Path snapshots. Never do this when updating an existing game.
2. Put your game's id, title and canvas in `game.toml`, then run `node tools/setup.mjs`. The id is
   permanent: 1–80 lowercase letters, digits or dashes, no leading dash. Choose one not already in Cubby's store.
   Set your first version in both `VERSION` and `src/game.js`. Before building the site,
   change `hostnames` in `hosting.toml` to **your** address (including the project path,
   without `https://` or a trailing slash), or the feed would link to the sample.
3. Fill in `DESIGN.md` before writing code: the named game you start from, the approved mocks, the controls,
   the rules, the skill ladder. Code does not start until every line is filled.
4. Replace the sample's rules, view, content, pictures and sounds (below). Keep `node --test` green.

## Optional multiplayer

Inside `createRules(kit)`, check `kit.multiplayer?.available` and keep solo play
available on older Cubbies and the plain browser page. Only when the player
enters Friends, use `const lobby = await kit.multiplayer.open()`. Handle a
rejected open, including leaving before it finishes. For example, pass the
game's own callbacks:

```js
lobby.on('friends', updateRoster) // initial cards immediately, then updates
lobby.on('code', ({ code, expiresAt }) => showCode(code, expiresAt))
lobby.on('invite', showInvitation)
lobby.on('connected', ({ friend, asHost }) => beginMatch(friend, asHost))
lobby.on('message', receiveMove)
lobby.on('status', updateStatus)
lobby.on('ended', endMatch)
lobby.on('error', handleFailure)
```

Pair once with `lobby.host()` and `lobby.join(code)` (a six-digit string). For a
saved friend use `lobby.invite(id)` and let the recipient choose `lobby.accept(id)`
or `lobby.decline(id)`. Send commands with `lobby.send(json)`. The game owns its
screens and must validate moves. Call `kit.multiplayer.close()` when leaving
multiplayer; returning to the title or quitting also closes it.
The full [multiplayer guide](https://github.com/davidguttman/cubby-arcade/blob/b314d00bbeadcefd27c54e0b0bd5e67058f91c14/docs/game-authoring.md#headless-multiplayer)
matches the SDK included here.

[Race to 10](kit/examples/turns.js) is a working headless example.
Run `node --test kit/tests/turns.test.js` locally. In `src/game.js`, use this
instead of opening a second lobby:

```js
import { openTurns } from '../kit/examples/turns.js'

async function enterFriends (kit) {
  const match = await openTurns(kit.multiplayer).catch(() => null)
  if (!match) return null // unavailable, cancelled or offline: keep solo available
  return match
}
```

After a successful open, use `match.lobby` for pairing and invitations, `match.play(1)` or
`match.play(2)` to move, and `match.total` to read the shared score.

## Where things are

| Path | What it is |
|---|---|
| `src/game.js` | The rules. Draws nothing, plays nothing: changes state, asks for sounds by name, announces events. |
| `src/draw.js` | The view. Paints a frame from the state, only with pictures from `art/`. |
| `src/layout.js` | Every position on screen, and each screen's block sketch. The view draws from it; `tools/block.mjs` turns it into the sketch the background is painted from. |
| `src/content.js` | All content (levels, rounds, creatures) as one list with a fixed shape. |
| `src/sounds.js` | The music's key, every effect (an instrument and its notes, or a file) and every music track. |
| `src/passwords.js` | Words that open the game at a given point: `index.html#two`. |
| `src/art.js`, `art/` | The pictures and how each was made (below). |
| `tools/` | `setup.mjs` (after changing game.toml), `block.mjs` (block sketches), `cut.py` (sprites), `sheet.html` (every screen on one page). |
| `tests/` | The game's own tests, the scripted player (`tests/player.js`) and old saves (`tests/saves/`). |
| `kit/` | The shared runtime, the connections to the browser and to Cubby, and the contract tests. **Never edit it**: `kit/tests/drift.test.js` fails if a byte changes. |
| `index.html`, `play.html` | The browser page (inside the Cubby Buddy shell) and the page Cubby runs. Written by `tools/setup.mjs`. |
| `hosting.toml` | What your static host must be set to: the build command, the publish folder, the header rules. |
| `VERSION` | The release version. Keep `VERSION` in `src/game.js` equal to it (a test checks). |

## The screen: 3:2, with a safe middle

Cubby games are 3:2: the new Buddy's screen is 720 by 480. The canvas in `game.toml` is one of 720x480, 360x240,
270x180 or 180x120 (`kit/canvas.js`; `tools/setup.mjs` refuses anything else). Lantern Path is 360x240, shown 2x.

- **The safe middle** is the centred 4:3 part of the canvas, the whole height: x 20..340 here (`SAFE` in
  `src/layout.js`, `frame.safe` in the view, `safe(W, H)` in `kit/canvas.js`). Everything a kid needs stays inside
  it: the player, targets, the cursor, hints, menus, the HUD. The kit draws the version on the title and the pause
  signs inside it too.
- **The old Buddy** has a 4:3 screen. It shows the canvas at full height and crops the sides to the safe middle,
  so the game must play completely from the middle alone.
- **The sides are real art**: every full-screen picture (title, rooms) is painted 3:2, edge to edge, so the sides
  are more of the scene. Never a black or flat band.
- **Widen, never cut.** Moving a 4:3 game: keep its height, grow its width to 3:2, keep today's picture as the
  safe middle and paint the new sides.
- `tests/game.test.js` fails a sprite drawn outside the safe middle and a full-screen picture that is not the
  canvas size.

## Pictures: pixel art, made this way

Make it pixel art: chunky 16-bit pixels like a SNES or Game Boy Advance game. It is what image models do well
when the result is shrunk by whole numbers, and it looks sharp on the handheld's small screen. Paintings,
3D renders and cut-paper styles go soft and muddy at 360 by 240.

Every picture comes from an image model, with a recipe in `art/recipes/` that says how to make it again
(its prompt, its reference pictures and the model). `art/style/style.txt` is one style line added to every prompt.

Follow these steps in order. The sample, Lantern Path, was made exactly this way; copy its recipes.

1. **Mock.** Generate a few rough pictures of the core moment and pick one with your user. The mock sets the
   look. It is never a game picture: never crop it, shrink it or draw sprites over it.
2. **Layout.** Put every position the code uses in `src/layout.js`: the canvas, where each thing stands, and
   for each screen a list of flat-colour blocks (sky, floor, path, walls) with `keep` boxes where sprites will
   stand. `src/draw.js` draws only from these numbers.
3. **Block sketch.** `node tools/block.mjs` draws each screen's blocks as `art/src/<screen>-block.png`.
4. **Paint each screen** with the block sketch and the approved mock as reference pictures: "The first picture
   is the exact layout: copy its bands and boxes in the same places. Inside the outlined boxes paint only plain
   ground. Use the second picture only for style." See `art/recipes/ground.json`. Shrink the result to the
   canvas size (360 by 240) with a box filter and save it under `art/`. One painted picture per screen, 3:2,
   painted edge to edge.
5. **Sprites** are separate from the screens: a sheet on a flat, plain background in an even grid, one per cell,
   with space between, all at one scale. Name the cells in its recipe (`names`, `cols`, `rows`, `height` in game
   pixels), then run
   `uv run --with pillow --with numpy --with scipy python tools/cut.py . lanterns pause`
   (or `pip install pillow numpy scipy` and `python3 tools/cut.py . lanterns pause`).
   It shrinks each sprite to its height with a clean outline and packs `art/atlas.png` and `art/atlas.js`.
   Use a background colour that appears nowhere in the sprites.
6. **Look.** Serve the folder and open `tools/sheet.html`: every screen at game size on one page. Screenshot it
   and put it beside the mock. Anything that looks broken, misplaced, smeared, cut off or unlike the mock is a
   bug, even when every test passes. Fix it before you show anyone.

Also:
- **The pause menu** draws sprites named `pause-play` and `pause-exit`: two signs (a play arrow, a little house).
- **The title** is a painted picture with your own lettering of the game's name. The kit draws the version over it.
- `art/cover.png` is the store cover: 3:2 like the game, 1620 by 1080, the game's name inside the middle two thirds.
  A 4:3 cover on a 3:2 game is pillarboxed on the new Buddy and never shows the sides.
- Frame big and close: the main character and anything you act on should be large on the screen.
- The art tests fail on a sprite sliced flat along a side, a sprite left with its background colour, and a
  picture with no recipe.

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
- `art/trailer.webm` is the store's attract video: 3:2, 720 by 480 (the whole canvas at one scale: 360x240 at 2x,
  180x120 at 4x, 270x180 at 8/3), 25 to 40 seconds of real play with the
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
`node tools/setup.mjs`, for `kit art cut` run `tools/cut.py`, and for simulation
checks (`kit sim`) run `node --test kit/tests/sims.test.js`.

## License

MIT (see `LICENSE`). The sample's art, music and name are examples: replace them with your own.
