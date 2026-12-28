// The plain browser side of a game: index.html calls boot() and that is all it does.
// Keys: arrows, Z or Space for A, X for B, Enter or P for Start (the same as Cubby's defaults).
//   #word          a password: opens the game at that point and replaces the save
//   ?reset         forget the save first
//   ?silent        every sound at no volume
//   ?capture       the sound goes to a recording, never the speakers; see kit/capture.js
//   ?trailer       for cutting a trailer: no music and no hints (frame.trailer is true)
//   ?seed=N        the same game every time
//   ?bot           the scripted player plays to the end on a throwaway save, silent; see kit/bot.js
//   ?bot=20        the same, giving up after 20 seconds instead of 120
//   ?bare          the bare canvas filling the window (also with ?capture, ?bot or ?trailer): every tool's page
// Without ?bare, index.html mounts the Cubby Buddy shell (kit/shell/) and hands it here as `shell`: the shell
// then owns the keys, gamepads, touch buttons and the page's lifecycle, and passes press and release on.
// This file and the shell are the only places a keyboard is read, and one of the two where a sound card is made.
// The game itself hears press and release and asks for sounds by name.
import { fitCanvas } from './fit.js'
import { fromHash } from './passwords.js'
import { createAudio } from './audio.js'
import { loadImages } from './art.js'

export const KEYS = Object.freeze({
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyZ: 'a', Space: 'a', KeyX: 'b', Enter: 'start', KeyP: 'start'
})

// One save per game in this browser, under the game's id.
export function browserStore (storage, id) {
  const name = (key) => id + ':' + key
  return {
    get (key) { const value = storage.getItem(name(key)); return value === null ? null : JSON.parse(value) },
    set (key, value) { storage.setItem(name(key), JSON.stringify(value)) },
    remove (key) { storage.removeItem(name(key)) }
  }
}

// The page's sound card and the way to its files, as the game's sound player. A browser with no
// sound card gets none, and the game runs silent.
export function pageAudio (win) {
  const Card = win.AudioContext || win.webkitAudioContext
  if (!Card) return null
  const context = new Card()
  const fetchTrack = win.fetch ? (file) => win.fetch(file).then(r => (r.ok ? r.arrayBuffer() : null)) : null
  return (tables) => createAudio({ ...tables, context, fetchTrack })
}

export function boot ({ win = globalThis, id, create, shell = null }) {
  const doc = win.document
  const canvas = doc.getElementById('screen')
  const query = new win.URLSearchParams(win.location.search)
  const saves = browserStore(win.localStorage, id)
  const bot = query.has('bot'); const capture = query.has('capture')
  if (query.has('reset')) saves.remove('save')
  const pictures = loadImages(win, create.files) // the game starts when every picture is in
  const game = create({
    canvas,
    saves,
    scratch: bot,
    silent: query.has('silent') || (bot && !capture), // the bot is silent unless it is being recorded
    capture,
    trailer: query.has('trailer'),
    audio: pageAudio(win),
    images: pictures.images,
    id,
    now: () => (win.Date ? win.Date.now() : 0), // only for the start and end of a run record
    seed: query.has('seed') ? Number(query.get('seed')) : null,
    // A page around this one may take the game away: it cancels the event. Nobody did: the title stays, with its music.
    onQuit: () => win.dispatchEvent(new win.CustomEvent('handheld:quit', { cancelable: true })) !== true
  })
  const password = () => { const word = fromHash(win.location.hash); if (word) game.jump(word) }
  password()
  win.addEventListener('hashchange', password)

  const unlock = () => { if (game.audio.unlock) game.audio.unlock() } // a browser lets sound start only once the player has pressed something
  if (shell) {
    // The shell's buttons, keys and gamepads, with select already mapped to start; kit/input.js drops anything else.
    shell.setGame({
      press: (button) => { game.press(button); unlock() },
      release: (button) => game.release(button),
      stop: () => { if (!bot) game.stop() },
      wake: () => game.wake()
    })
    win.addEventListener('pagehide', () => game.stop())
  } else {
    const down = new Map() // key code -> the button it went down as
    const letGo = () => { for (const button of new Set(down.values())) game.release(button); down.clear() }
    win.addEventListener('keydown', (e) => {
      const button = KEYS[e.code]
      if (!button) return
      e.preventDefault()
      if (e.repeat || down.has(e.code)) return
      const already = [...down.values()].includes(button)
      down.set(e.code, button)
      if (!already) game.press(button)
      unlock()
    })
    win.addEventListener('keyup', (e) => {
      const button = down.get(e.code)
      if (!button) return
      down.delete(e.code)
      if (![...down.values()].includes(button)) game.release(button)
    })
    const hide = () => { if (bot) return; letGo(); game.stop() } // the bot plays on in a window nobody is looking at
    const show = () => { if (!doc.hidden) game.wake() }
    win.addEventListener('blur', hide)
    win.addEventListener('focus', show)
    doc.addEventListener('visibilitychange', () => (doc.hidden ? hide() : show()))
    win.addEventListener('pagehide', () => game.stop())
  }

  if (!shell) fitCanvas(canvas, win) // in the shell the Cubby Buddy's screen sizes it
  const failed = (error) => { (win.kitErrors = win.kitErrors || []).push(String(error && error.message || error)); throw error }
  const begun = pictures.ready ? pictures.ready.then(() => game.start(), failed) : (game.start(), null)
  if (shell) {
    // The boot screen leaves once the game is made and its first frame is drawn, never on a timer.
    Promise.resolve(begun).then(() => {
      shell.completeLoadingStep('game')
      return new Promise(resolve => win.requestAnimationFrame(resolve))
    }).then(() => { shell.completeLoadingStep('frame'); return shell.ready() })
      .then(ok => { if (!ok) failed(Error('the Cubby Buddy shell did not load')) })
      .catch(() => {})
  }
  win.game = game
  // Loaded only when asked for, by a name the page's preloader cannot see, so a normal visit never requests them.
  const load = (path) => import(path)
  const recording = capture ? load('./capture.js').then(({ attachCapture }) => attachCapture({ win, game, canvas })).catch(() => null) : Promise.resolve(null)
  let botReady = null
  if (bot) {
    // With ?bot&capture the run is a take: the recorder is handed to the bot, which starts and stops it.
    botReady = Promise.all([load('./bot.js'), load('../tests/player.js'), recording, begun])
      .then(([{ runBot }, { next }, recorder]) => runBot({ win, game, next, recorder: recorder && game.audio.stream ? recorder : null, ...(Number(query.get('bot')) > 0 ? { limit: Number(query.get('bot')) * 1000 } : {}), ...(Number(query.get('pace')) > 0 ? { pace: Number(query.get('pace')) } : {}) }))
      .catch(error => { win.botReport = { done: true, ok: false, why: 'the bot could not load: ' + (error && error.message || error), errors: win.kitErrors || [] }; return win.botReport })
  }
  return { game, saves, botReady, begun }
}
