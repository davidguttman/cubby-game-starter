// The Cubby side of a game: play.html calls boot() and that is all it does.
// kit/core/ holds Cubby's own host files (see kit/core/CORE.json for the commit they came from);
// they are loaded by play.html before this runs and are never edited here.
//   ?silent        every sound at no volume, for checking the page in a browser that must stay quiet
//   ?seed=N        the same game every time
//   ?test=word     start at a password on a throwaway save; the player's save is not read or written
import { fitCanvas } from './fit.js'
import { pageAudio } from './browser.js'
import { loadImages } from './art.js'

export function boot ({ win = globalThis, id, create }) {
  const canvas = win.document.getElementById('screen')
  const query = new win.URLSearchParams(win.location.search)
  const platform = win.HandheldPlatform.createPlatform(win.HandheldPlatformOptions)
  const host = win.HandheldSDK.createGameHost({ platform, gameId: id })
  const word = query.get('test')
  const pictures = loadImages(win, create.files) // the game starts when every picture is in
  const game = create({
    canvas,
    saves: host.saves,
    multiplayer: host.multiplayer,
    scratch: word !== null,
    silent: query.has('silent'),
    audio: pageAudio(win),
    images: pictures.images,
    id,
    now: () => (win.Date ? win.Date.now() : 0), // only for the start and end of a run record
    seed: query.has('seed') ? Number(query.get('seed')) : null,
    // The game is already back on its title with the save written; Cubby hears this and goes to its shelf.
    onQuit: () => win.dispatchEvent(new win.CustomEvent('handheld:quit'))
  })
  if (word) game.jump(word)
  fitCanvas(canvas, win)
  host.input.attachPointer(canvas, () => 'a') // a tap on the screen is A
  // The host passes on presses and releases with remapping done, and stops and wakes the game around its own menu.
  // Each press also opens the sound card, in case this browser held it shut until one.
  const press = (button) => { game.press(button); if (game.audio.unlock) game.audio.unlock() }
  const begin = () => { host.start({ press, release: game.release, start: game.start, wake: game.wake, stop: game.stop }); game.start() }
  if (pictures.ready) pictures.ready.then(begin, (error) => { (win.kitErrors = win.kitErrors || []).push(String(error && error.message || error)); throw error })
  else begin()
  win.addEventListener('handheld:sleep', () => { game.sleep() })
  win.addEventListener('pagehide', () => host.dispose())
  win.game = game
  return { game, host }
}
