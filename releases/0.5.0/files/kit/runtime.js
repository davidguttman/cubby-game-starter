// The game object. assemble(parts, opts) puts a game's rules, view, content, sounds and passwords
// behind the same few controls in every game:
//   press(button) release(button)   the only way buttons get in
//   tick(ms)                        the only way time gets in (the page's frame loop calls it too)
//   start() stop() wake()           what a host calls when the game is shown, hidden and shown again
//   sleep()                         save now (the device is going to sleep)
//   jump(word)                      a password: rebuild that point in the game and replace the save
//   state                           a frozen copy of everything, for tests and tools
// The kit owns the title, the version on it, the pause menu, leaving, saving and the button fence,
// so no game can leave them out. Nothing here reads a keyboard, a gamepad, storage or the wall clock.
import { STEP, createLoop } from './loop.js'
import { rng } from './rng.js'
import { createInput } from './input.js'
import { createClock } from './clock.js'
import { createScenes } from './scene.js'
import { createSaves, memoryStore } from './save.js'
import { createPasswords } from './passwords.js'
import { pausePress, drawPause } from './pause.js'
import { drawVersion, VERSION_FORM } from './title.js'
import { createNullAudio } from './audio.js'
import { createArt } from './art.js'
import { createRecords } from './records.js'
import { createHints } from './hints.js'
import { SIZES, OLD_SIZES, isSize, isOldSize, safe as safeOf, sizeList } from './canvas.js'

export { SIZES, OLD_SIZES } // kit/canvas.js: 3:2 for every game; the old 4:3 sizes still run for games made before 0.10.0
const freeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v) } return v }
const browserFrames = () => (typeof requestAnimationFrame === 'function'
  ? { request: (fn) => requestAnimationFrame(fn), cancel: (h) => cancelAnimationFrame(h) }
  : null)

export function assemble (parts, opts = {}) {
  const { game: G, draw: D, content: C, sounds: SND, passwords: P, art: ART = {} } = parts
  const {
    canvas = null, // where to draw; null draws nothing (tests of rules alone)
    saves = null, // the host's store: get(key) set(key, value) remove(key)
    multiplayer = null, // opt-in Cubby Friends service, absent on a plain page
    random = null, // a function like Math.random; overrides seed
    seed = null, // a number: the same seed gives the same game
    silent = false, // every sound runs, at no volume
    capture = false, // sound goes to a recording, never to speakers
    trailer = false, // a trailer is being cut: no music (one bed is laid under afterwards) and the game shows no hints
    scratch = false, // test links: play on a throwaway save and never touch the player's
    id = 'game', // the game's id, for its run records
    now = null, // () => the time in ms, from the host, for the start and end of a run record; the kit reads no clock itself
    images = null, // the pictures src/art.js names, as { file: image }, loaded by the host; null draws stand-ins
    audio = null, // the sound player, or a function that makes one from { sounds, tracks, scale, silent, capture }; the silent stand-in when left out
    onQuit = null, // called once when the player leaves from the pause menu; a host that keeps the game on screen (it has no shelf to go to) returns false
    frames = browserFrames() // { request, cancel } for the frame loop; null means the caller ticks
  } = opts
  if (!VERSION_FORM.test(G.VERSION)) throw Error(`VERSION must look like 1.2.3, not "${G.VERSION}"`)
  if (!scratch && !saves) throw Error('A game needs a save store: pass saves, or scratch: true')
  let ctx = null; let W = 0; let H = 0; let SAFE = null
  if (canvas) {
    W = canvas.width; H = canvas.height
    if (!isSize(W, H) && !isOldSize(W, H)) throw Error(`The canvas must be ${sizeList()} (3:2), not ${W}x${H}`)
    SAFE = safeOf(W, H)
    ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false
  }
  const theSeed = random ? null : (Number.isFinite(seed) ? seed >>> 0 : Math.floor(Math.random() * 4294967296))
  const sounds = SND.SOUNDS || {}; const tracks = SND.TRACKS || {}
  const known = (table, name) => Object.prototype.hasOwnProperty.call(table, name)
  const tables = { sounds, tracks, scale: SND.SCALE || null, silent, capture, trailer }
  const sound = (typeof audio === 'function' ? audio(tables) : audio) || createNullAudio(tables)
  const input = createInput(); const clock = createClock(); const scenes = createScenes()
  const saver = createSaves({ store: scratch ? memoryStore() : saves, version: G.SAVE_VERSION, fresh: G.newSave, repair: G.repair })
  const words = createPasswords(P.PASSWORDS, saver)
  const titleTrack = known(tracks, 'title') ? 'title' : null

  let screen = 'title' // 'title' or 'game'
  let paused = null // { cursor } while the pause menu is up
  let running = false // false while the host has the game stopped
  let playing = false // the rules have a game going
  let S = null // the save the rules are playing on
  let quiet = false // left from the menu: sound stays off until the next press
  let begun = false; let quits = 0; let painted = 0
  let track = titleTrack; let heard = null
  let layers = null; let heardLayers = null // how many stems of a stems track sound (src/sounds.js); null: all
  const sent = new Set() // buttons the rules have been told are down
  let fresh = []; let queue = []; const taken = []

  // One run record per sitting (records.js), kept in the same store as the save.
  const runStore = scratch ? memoryStore() : (saves || memoryStore())
  const records = createRecords({ store: runStore, game: id, version: G.VERSION, now: now || (() => 0), random: rng((theSeed ?? 1) ^ 0x9e3779b9), lessons: Object.fromEntries((C.CONTENT || []).map(row => [row.id, row.lesson || 'none'])) })
  const hints = createHints({ rows: C.CONTENT || [], situations: C.HINTS === undefined ? {} : C.HINTS, store: runStore, off: trailer, shown: (row, name) => records.event('hint', name ? { level: row, kind: 'idle', hint: name } : { level: row, kind: 'idle' }) })
  const emit = (event) => {
    fresh.push(event); taken.push(event); if (taken.length > 2000) taken.shift()
    if (event.t === 'pause' || event.t === 'resume') records.event(event.t)
    else if (event.t === 'done' && event.id !== undefined) { records.cleared(event.id); hints.cleared(event.id) }
  }
  // Every held button goes dead until it is let go, and the rules are told theirs came up.
  function fence () {
    input.fence()
    for (const button of [...sent]) { sent.delete(button); rules.release(button) }
  }
  function syncSound () {
    if (!begun) return
    const want = running && !paused && !quiet
    if (want && sound.state === 'suspended') sound.resume()
    else if (!want && sound.state === 'running') sound.suspend()
  }
  const keep = () => { if (playing && rules.keep) rules.keep(S); return playing ? saver.write(S) : true }

  const kit = {
    random: random || rng(theSeed),
    multiplayer,
    clock,
    scenes,
    content: C,
    get save () { return S },
    // Change the save and write it; false (and nothing changed) if the write failed. Call it before a payoff plays.
    commit: (change) => saver.commit(S, change),
    sound (name) { if (!known(sounds, name)) throw Error(`Unknown sound "${name}": add it to src/sounds.js`); queue.push(name) },
    track (name) { if (name !== null && !known(tracks, name)) throw Error(`Unknown track "${name}": add it to src/sounds.js`); track = name },
    // How many parts of a track with stems sound (the first n); the change waits for the next bar line. Say it whenever it changes.
    layers (n) { if (!(Number.isInteger(n) && n >= 0)) throw Error(`kit.layers takes a whole number, not ${n}`); layers = n },
    emit,
    // A line in the run record: 'attempt', 'choice' or 'game.<name>' (records.js).
    record: (k, more) => records.record(k, k === 'attempt' ? { hinted: hints.showed, ...more } : more), // the kit knows whether a hint showed
    // A situation hint (HINTS in src/content.js, see hints.js): say every step whether it holds, and when the player got out of it.
    situation: (name, holds) => hints.situation(name, holds),
    solved: (name) => hints.solved(name),
    down: (button) => sent.has(button),
    fence,
    // Back to the title without leaving the game (after an ending, say).
    title: () => toTitle()
  }
  const rules = G.createRules(kit)

  function enter (save) {
    fence()
    clock.reset(); scenes.clear()
    S = save; paused = null; screen = 'game'; playing = true
    records.begin({ resumed: JSON.stringify(S) !== JSON.stringify(G.newSave()) })
    rules.begin(S)
    emit({ t: 'begin' })
  }
  function toTitle () {
    fence()
    multiplayer?.close() // also cancels an open that has not finished
    clock.reset(); scenes.clear() // a half-played scene cannot wake later
    playing = false; paused = null; screen = 'title'; track = titleTrack; layers = null
    emit({ t: 'title' })
  }
  function leave () {
    keep() // save first
    quiet = true
    toTitle() // a playable title, with every held button fenced
    sound.stop(); heard = null; heardLayers = null // drop what was sounding; sound stays suspended, never resumed on the way out
    syncSound()
    records.end('quit')
    quits++; emit({ t: 'quit' })
    // A host that is taking the game away (Cubby, going to its shelf) gets silence until the next press. One that says it
    // is not (false) leaves the title on screen, and a title left alone plays: its music comes back, from the beginning.
    if (onQuit && onQuit() === false) { quiet = false; syncSound() }
  }

  function press (button) {
    if (!input.press(button)) return
    if (!running) { input.fence(); return } // pressed while stopped: dead until let go
    if (quiet) { quiet = false; syncSound() }
    hints.press() // any press hides a hint and starts its wait again
    if (paused) {
      const { cursor, action } = pausePress(paused.cursor, button)
      if (action === 'resume') { fence(); paused = null; syncSound(); emit({ t: 'resume' }) }
      else if (action === 'exit') leave()
      else if (cursor !== paused.cursor) { paused.cursor = cursor; emit({ t: 'cursor', cursor }) }
      else emit({ t: 'nope', button }) // a button with nothing to do says so; the view may shake
      return
    }
    if (screen === 'title') {
      // A view whose title plays something (an attract reel) may keep a press for itself: titlePress(button) true means
      // "that press brought my title card back, it did not start the game". The next one is asked afresh.
      if (typeof D.titlePress === 'function' && D.titlePress(button) === true) { emit({ t: 'title-press', button }); return }
      if (button === 'a' || button === 'start') enter(saver.load().save); else emit({ t: 'nope', button })
      return
    }
    if (button === 'start') { fence(); paused = { cursor: 0 }; syncSound(); emit({ t: 'pause' }); return }
    sent.add(button)
    rules.press(button)
  }
  function release (button) {
    input.release(button)
    if (sent.delete(button)) rules.release(button)
  }

  function step (ms) {
    if (paused) return
    clock.tick(ms); scenes.tick(ms)
    if (playing) {
      rules.step(ms)
      records.tick(ms)
      const at = rules.state || {}
      if (at.ended) { if (records.current) records.end('complete'); hints.at(null) } else { records.level(at.row ?? null); hints.at(at.row ?? null); hints.tick(ms) }
    }
  }
  const art = createArt(ART, images)
  function paint () {
    const live = sound.state === 'running'
    if (live && sound.tend && ++painted % 30 === 0) sound.tend() // a sound card that did not carry on after a pause is asked again
    if (live && heard !== track) { sound.track(track, clock.now); heard = track }
    if (live && heardLayers !== layers && sound.layers) { if (layers !== null) sound.layers(layers, clock.now); heardLayers = layers }
    for (const name of queue.splice(0)) if (live) sound.play(name, clock.now)
    const events = fresh; fresh = []
    if (!ctx) return
    const frame = { screen, paused: paused ? { cursor: paused.cursor } : null, time: clock.now, W, H, safe: SAFE, version: G.VERSION, save: S, play: playing ? rules.state : null, events, art, trailer, music: (capture || trailer) ? false : (sound.position || null), hint: playing && !paused ? hints.current : null }
    D.draw(ctx, frame)
    if (screen === 'title' && G.TITLE_VERSION !== false) drawVersion(ctx, G.VERSION, W, H) // on unless the game says TITLE_VERSION = false
    if (paused) (D.drawPause || drawPause)(ctx, frame)
  }
  const loop = createLoop({ step, after: paint, frames })

  function start () {
    if (!begun) { begun = true; sound.start() }
    if (running) return
    running = true
    fence()
    loop.start()
    syncSound()
  }
  function stop () {
    if (!running) return
    running = false
    fence()
    loop.stop()
    keep(); records.keep()
    syncSound()
  }

  return Object.freeze({
    version: G.VERSION,
    passwords: words.words,
    audio: sound,
    press,
    release,
    tick: (ms) => (running ? loop.tick(ms) : 0),
    start,
    wake: start, // a host calls start() then wake() when it shows the game again; both mean the same
    stop,
    hints: { get current () { return hints.current }, retired: (row) => hints.retired(row) },
    sleep: () => { if (records.current) { records.event('sleep'); records.keep() } return keep() },
    records: { get current () { return records.current }, all: () => records.all() },
    // A password. Unknown words change nothing and return false.
    jump (word) {
      const save = words.resolve(word)
      if (!save) return false
      saver.write(save)
      enter(save)
      emit({ t: 'jump', word: String(word) })
      return true
    },
    // Events since the last call, oldest first.
    take: () => taken.splice(0),
    get state () {
      const play = playing ? rules.state : null
      return freeze(JSON.parse(JSON.stringify({
        screen, paused: !!paused, cursor: paused ? paused.cursor : null, running, time: clock.now, version: G.VERSION, seed: theSeed, silent, capture, trailer, scratch,
        save: S, play, ended: !!(play && play.ended), scene: scenes.active, audio: sound.state, track, layers, quits, held: input.held, fenced: input.blocked
      })))
    }
  })
}

export { STEP }
