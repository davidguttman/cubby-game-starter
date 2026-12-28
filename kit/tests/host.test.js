// Check 3, the Cubby part: Cubby's real host files (kit/core/, loaded as play.html loads them) accept
// this game, and the wiring in kit/cubby.js does what Cubby expects. There is no browser here: the
// window, document and storage are small stand-ins, and everything between them and the game is real.
import { runBot } from '../bot.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { create, parts } from '../main.js'
import { assemble } from '../runtime.js'
import { boot } from '../cubby.js'
import { boot as browserBoot, KEYS } from '../browser.js'
import { STEP } from '../loop.js'
import { read, stubCanvas, tap } from './stub.js'
import { standInCard, settle } from './soundcard.js'
import { attachCapture } from '../capture.js'

const manifest = JSON.parse(read('kit/manifest.json'))
const { id, canvas: [W, H] } = manifest.game

// A window with just enough in it for a page script: events, storage, a canvas and frames run by hand.
function fakeWindow ({ search = '', hash = '' } = {}) {
  const listeners = {}; const docListeners = {}; const kept = new Map(); const frames = []; const fired = []
  const canvas = Object.assign(stubCanvas(W, H), {
    style: {}, listeners: {},
    addEventListener (type, fn) { (canvas.listeners[type] ??= []).push(fn) },
    removeEventListener () {},
    getBoundingClientRect: () => ({ width: 720, height: 480 }) // the new Buddy's screen
  })
  const document = {
    hidden: false,
    hasFocus: () => true,
    getElementById: (name) => (name === 'screen' ? canvas : null),
    addEventListener (type, fn) { (docListeners[type] ??= []).push(fn) },
    removeEventListener (type, fn) { docListeners[type] = (docListeners[type] || []).filter(f => f !== fn) }
  }
  const win = {
    document,
    navigator: { getGamepads: () => [] },
    location: { search, hash, pathname: '/play.html', protocol: 'https:' },
    localStorage: {
      getItem: (k) => (kept.has(k) ? kept.get(k) : null),
      setItem: (k, v) => { kept.set(k, String(v)) },
      removeItem: (k) => { kept.delete(k) },
      key: (i) => [...kept.keys()][i] ?? null,
      get length () { return kept.size }
    },
    URLSearchParams,
    CustomEvent: class { constructor (type, init = {}) { this.type = type; this.detail = init.detail } },
    addEventListener (type, fn) { (listeners[type] ??= []).push(fn) },
    removeEventListener (type, fn) { listeners[type] = (listeners[type] || []).filter(f => f !== fn) },
    dispatchEvent (event) { fired.push(event.type); for (const fn of [...(listeners[event.type] || [])]) fn(event); return true },
    requestAnimationFrame (fn) { frames.push(fn); return frames.length },
    cancelAnimationFrame () {},
    console
  }
  win.window = win; win.self = win
  const send = (type, event = {}) => win.dispatchEvent({ type, preventDefault () {}, ...event })
  return {
    win, canvas, document, kept, fired, send, frames,
    key: (type, code) => send(type, { code, repeat: false }),
    visibility (hidden) { document.hidden = hidden; for (const fn of docListeners.visibilitychange || []) fn() }
  }
}

// play.html, without the browser: the same four host scripts in the same order, then kit/cubby.js.
function cubby (options) {
  const page = fakeWindow(options)
  const html = read('play.html')
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  vm.createContext(page.win)
  for (const src of scripts) vm.runInContext(read(src), page.win, { filename: src })
  const made = boot({ win: page.win, id, create: (opts) => create({ ...opts, frames: null }) })
  return { ...page, ...made, scripts }
}

test('play.html loads Cubby\'s host files from kit/core/, in order, and hands over to kit/cubby.js', () => {
  const html = read('play.html')
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  assert.deepEqual(scripts, ['kit/core/preferences.js', 'kit/core/input.js', 'kit/core/platform.js', 'kit/core/sdk.js'])
  assert.match(html, /<link rel="stylesheet" href="kit\/core\/screen\.css">/)
  assert.match(html, new RegExp(`boot\\(\\{ id: '${id}', create \\}\\)`))
  assert.match(read('index.html'), new RegExp(`boot\\(\\{ id: '${id}', create, shell \\}\\)`))
})

test('Cubby\'s real sdk.js accepts the game, and its input reaches the game\'s press and release', () => {
  const { game, key, win, host } = cubby()
  assert.equal(typeof win.HandheldSDK.createGameHost, 'function')
  assert.equal(typeof host.multiplayer.open, 'function')
  assert.equal(host.multiplayer.available, false, 'solo works even on a host without Friends')
  assert.equal(game.state.running, true); assert.equal(game.state.screen, 'title')
  key('keydown', 'KeyZ'); game.tick(STEP) // Cubby's default key for A
  assert.equal(game.state.screen, 'game', 'A from Cubby\'s input starts the game')
  key('keyup', 'KeyZ')
  key('keydown', 'Enter'); game.tick(STEP); key('keyup', 'Enter')
  assert.equal(game.state.paused, true, 'Start from Cubby\'s input opens the game\'s own menu')
})

test('the real sdk.js refuses a game with no release, so the check means something', () => {
  const { win } = cubby()
  const host = win.HandheldSDK.createGameHost({ platform: win.HandheldPlatform.createPlatform({}), gameId: id })
  assert.throws(() => host.start({ press () {}, stop () {}, wake () {} }), /press\(button\) and release\(button\)/)
  host.dispose()
})

test('multiplayer reaches the rules unopened and closes on title or quit, not pause', () => {
  const { win } = fakeWindow()
  const actions = []
  const multiplayer = { available: true, open: () => actions.push('open'), close: () => actions.push('close') }
  win.HandheldPlatform = { createPlatform: () => ({}) }
  win.HandheldSDK = { createGameHost: () => ({ multiplayer, input: { attachPointer () {} }, start () {} }) }
  let kit
  const rules = { ...parts.game, createRules (k) { kit = k; return parts.game.createRules(k) } }
  const make = (opts) => assemble({ ...parts, game: rules }, { ...opts, scratch: true, frames: null })
  const { game } = boot({ win, id, create: make })
  assert.equal(kit.multiplayer, multiplayer)
  game.jump('start')
  assert.deepEqual(actions, [], 'no networking just from playing solo')
  kit.multiplayer.open()
  tap(game, 'start'); tap(game, 'b')
  game.stop(); game.wake()
  assert.deepEqual(actions, ['open'], 'pausing keeps the connection')
  tap(game, 'start'); tap(game, 'right'); tap(game, 'a')
  assert.deepEqual(actions, ['open', 'close'])
  game.jump('start')
  kit.multiplayer.open()
  kit.title()
  assert.deepEqual(actions, ['open', 'close', 'open', 'close'])
  make({})
  assert.equal(kit.multiplayer, null, 'a standalone game needs no Friends service')
})

test('Cubby\'s system menu stops the game and closing it wakes the game', () => {
  const { game, key, win } = cubby()
  key('keydown', 'KeyZ'); key('keyup', 'KeyZ'); game.tick(STEP)
  const open = (yes) => win.dispatchEvent({ type: 'handheld:system-menu', detail: { open: yes } })
  open(true)
  assert.equal(game.state.running, false); assert.equal(game.state.audio, 'suspended')
  const time = game.state.time; game.tick(2000)
  assert.equal(game.state.time, time, 'no time passes under Cubby\'s menu')
  open(false)
  assert.equal(game.state.running, true); assert.equal(game.state.audio, 'running')
})

test('a hidden page stops the game; shown again, it wakes', () => {
  const { game, visibility } = cubby()
  visibility(true); assert.equal(game.state.running, false)
  visibility(false); assert.equal(game.state.running, true)
})

test('saves go through Cubby\'s store under the game\'s id, and handheld:sleep writes one', () => {
  const { game, key, kept, win } = cubby()
  key('keydown', 'KeyZ'); key('keyup', 'KeyZ'); game.tick(STEP)
  win.dispatchEvent({ type: 'handheld:sleep', detail: { reason: 'button' } })
  const name = `handheld:${id}:save`
  assert.ok(kept.has(name), `the save is at ${name}`)
  assert.deepEqual(JSON.parse(kept.get(name)), game.state.save)
  // beside the save: who is playing (a random id, never a name) and the run records of the last sittings
  assert.deepEqual([...kept.keys()].filter(k => k.includes(id)).sort(), [`handheld:${id}:player`, `handheld:${id}:runs`, name].sort(), 'the save, the player id and the run records, and nothing else')
  const runs = JSON.parse(kept.get(`handheld:${id}:runs`)); assert.equal(runs.length, 1); assert.equal(runs[0].game, id)
  assert.ok(runs[0].events.some(e => e.k === 'sleep'), 'going to sleep is in the run record')
})

test('leaving from the pause menu fires handheld:quit once, after the game is back on its title', () => {
  const { game, key, fired, win } = cubby()
  let seen = null
  win.addEventListener('handheld:quit', () => { seen = { screen: game.state.screen, audio: game.state.audio } })
  const tap = (code) => { key('keydown', code); game.tick(STEP); key('keyup', code); game.tick(STEP) }
  tap('KeyZ'); tap('Enter'); tap('ArrowRight'); tap('KeyZ')
  assert.deepEqual(fired.filter(type => type === 'handheld:quit'), ['handheld:quit'])
  assert.deepEqual(seen, { screen: 'title', audio: 'suspended' })
})

test('on Cubby a tap on the screen is A', () => {
  const { game, canvas } = cubby()
  for (const fn of canvas.listeners.pointerdown || []) fn({ pointerId: 1, preventDefault () {} })
  game.tick(STEP)
  assert.equal(game.state.screen, 'game')
})

test('on Cubby ?test=word starts at a password on a throwaway save', () => {
  const { game, kept } = cubby({ search: '?test=done&silent' })
  assert.equal(game.state.scratch, true); assert.equal(game.state.silent, true); assert.equal(game.state.screen, 'game')
  game.sleep(); game.stop()
  assert.deepEqual([...kept.keys()].filter(k => k.includes(id)), [], 'the player\'s save is not written')
})

// ---- the plain browser page (kit/browser.js)

function browser (options) {
  const page = fakeWindow(options)
  const made = browserBoot({ win: page.win, id, create: (opts) => create({ ...opts, frames: null }) })
  return { ...page, ...made }
}

test('the browser page: keys become the seven buttons, held keys do not repeat', () => {
  assert.deepEqual([...new Set(Object.values(KEYS))].sort(), ['a', 'b', 'down', 'left', 'right', 'start', 'up'])
  const { game, key, send } = browser()
  send('keydown', { code: 'KeyQ' }); game.tick(STEP)
  assert.equal(game.state.screen, 'title')
  key('keydown', 'KeyZ'); game.tick(STEP)
  assert.equal(game.state.screen, 'game')
  send('keydown', { code: 'KeyZ', repeat: true })
  assert.deepEqual(game.state.held, ['a'])
  key('keyup', 'KeyZ')
  assert.deepEqual(game.state.held, [])
})

test('the browser page in the Cubby Buddy shell: the shell\'s buttons reach press and release; the page reads no keys itself', async () => {
  const page = fakeWindow({ search: '?silent' })
  const steps = []; let adapter = null
  const shell = { setGame (g) { adapter = g }, completeLoadingStep (name) { steps.push(name); return true }, ready: async () => true }
  const { game, begun } = browserBoot({ win: page.win, id, create: (opts) => create({ ...opts, frames: null }), shell })
  assert.equal(typeof adapter.press, 'function'); assert.equal(typeof adapter.release, 'function')
  page.send('keydown', { code: 'KeyZ' }); game.tick(STEP)
  assert.equal(game.state.screen, 'title', 'with the shell mounted, only the shell reads keys')
  adapter.press('a'); game.tick(STEP)
  assert.equal(game.state.screen, 'game', 'the shell\'s A starts the game')
  adapter.press('x'); assert.deepEqual(game.state.held, ['a'], 'a button the game has not got is dropped')
  adapter.release('a'); assert.deepEqual(game.state.held, [])
  assert.equal(page.canvas.style.width, undefined, 'the shell sizes the canvas, not fitCanvas')
  await begun; await null
  for (const fn of page.frames.splice(0)) fn(0)
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(steps, ['game', 'frame'], 'the boot screen leaves after the game is made and has drawn')
})

test('the browser page: #word is a password that replaces the save, ?reset forgets it, ?silent and ?seed pass through', () => {
  const first = browser({ hash: '#done', search: '?silent&seed=5' })
  assert.equal(first.game.state.screen, 'game'); assert.equal(first.game.state.silent, true); assert.equal(first.game.state.seed, 5)
  const name = `${id}:save`
  assert.deepEqual(JSON.parse(first.kept.get(name)), first.game.state.save)
  first.win.location.hash = '#start'; first.send('hashchange')
  assert.deepEqual(JSON.parse(first.kept.get(name)), first.game.state.save, 'changing the word in the address works too')
  const page = fakeWindow({ search: '?reset' }); page.kept.set(name, JSON.stringify({ v: 1 }))
  browserBoot({ win: page.win, id, create: (opts) => create({ ...opts, frames: null }) })
  assert.equal(page.kept.has(name), false)
  assert.equal(browser().game.state.screen, 'title', 'no word, no jump')
})

test('the browser page: losing focus lets every key go and stops the game', () => {
  const { game, key, send } = browser()
  key('keydown', 'KeyZ'); key('keyup', 'KeyZ'); game.tick(STEP)
  key('keydown', 'ArrowRight')
  send('blur')
  assert.equal(game.state.running, false); assert.deepEqual(game.state.held, [])
  send('focus')
  assert.equal(game.state.running, true)
})

// ---- check 29's player: ?bot on the browser page (kit/bot.js)

// A page opened with ?bot, its frames run by hand at 60 a second. The game's loop and the bot share them, as in a browser.
async function botPage ({ hash = '', player = null } = {}) {
  const page = fakeWindow({ search: '?bot', hash }); const timers = []; const queue = []; let now = 0; let made = null
  page.win.setTimeout = (fn) => { timers.push(fn) }
  page.win.performance = { getEntriesByType: () => [1, 2, 3] }
  page.win.kitErrors = []
  page.win.requestAnimationFrame = (fn) => { queue.push(fn); return queue.length }
  const frames = { request: (fn) => page.win.requestAnimationFrame(fn), cancel () {} }
  const { game, botReady } = browserBoot({ win: page.win, id, create: (opts) => { made = opts; return create({ ...opts, frames }) } })
  let report = await botReady
  if (player) { report.done = true; report = runBot({ win: page.win, game, next: player, limit: 2000 }) } // swap in another player
  const pump = (n, each = null) => { for (let i = 0; i < n && !report.done; i++) { now += 1000 / 60; if (each) each(i); for (const fn of queue.splice(0)) fn(now) } }
  return { ...page, game, made, pump, timers, report }
}

test('?bot plays the game to its end in the page, on a throwaway save, silent, and reports', async () => {
  const page = await botPage(); const report = page.report
  assert.equal(page.made.scratch, true); assert.equal(page.made.silent, true)
  page.send('blur')
  assert.equal(page.game.state.running, true, 'the bot plays on when the window loses focus')
  page.pump(20000)
  assert.equal(report.done, true); assert.equal(report.why, null)
  assert.equal(report.ended, true); assert.equal(report.ok, true)
  assert.equal(page.win.botReport, report)
  assert.ok(report.moves > 0 && report.frames > report.moves)
  assert.ok(report.fps > 55 && report.fps < 65, `fps ${report.fps}`)
  assert.equal(report.requests, 3)
  assert.ok(Object.values(report.sound.sounds).reduce((a, b) => a + b, 0) > 0, 'the report says which sounds were asked for')
  assert.ok(Array.isArray(report.sound.tracks) && report.sound.state === 'running')
  assert.equal(page.kept.size, 0, 'the bot never touches the player\'s save')
})

test('?bot fails on a page error, on a game that will not end, and on a window with no frames', async () => {
  const noisy = await botPage()
  noisy.pump(20000, (i) => { if (i === 3) noisy.win.kitErrors.push('boom') })
  assert.equal(noisy.report.done, true); assert.equal(noisy.report.ok, false); assert.deepEqual(noisy.report.errors, ['boom'])
  const stuck = await botPage({ player: () => null })
  stuck.pump(20000)
  assert.equal(stuck.report.ok, false); assert.match(stuck.report.why, /not finished after 2 s/)
  const hidden = await botPage()
  hidden.timers.forEach(fn => fn())
  assert.equal(hidden.report.ok, false); assert.match(hidden.report.why, /no frames/)
})

test('both pages show the canvas at whole multiples of its size', () => {
  for (const make of [cubby, browser]) {
    const { canvas } = make()
    assert.equal(canvas.style.width, Math.floor(720 / W) * W + 'px')
  }
})

// ---- sound: the two pages are the only places a sound card is made (kit/browser.js, kit/cubby.js)

// A page whose browser has a sound card. Like a real browser it may hold the card shut until a key is pressed.
function withCard (make, { blocked = false, ...options } = {}) {
  const card = standInCard(); const made = []; let open = !blocked
  const resume = card.resume
  card.resume = () => (open ? resume() : (card.record.calls.push('resume'), Promise.resolve())) // asked, and refused
  const page = make({ ...options, prepare (win) { win.AudioContext = function () { made.push(card); return card }; win.fetch = (file) => Promise.resolve({ ok: false }) } })
  return { ...page, card, made, allow: () => { open = true } }
}
const withPrepare = (make) => ({ prepare, ...options } = {}) => {
  if (make === cubby) return cubbyWith(options, prepare)
  const page = fakeWindow(options); prepare(page.win)
  return { ...page, ...browserBoot({ win: page.win, id, create: (opts) => create({ ...opts, frames: null }) }) }
}
function cubbyWith (options, prepare) {
  const page = fakeWindow(options)
  const scripts = [...read('play.html').matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  vm.createContext(page.win)
  for (const src of scripts) vm.runInContext(read(src), page.win, { filename: src })
  prepare(page.win)
  return { ...page, ...boot({ win: page.win, id, create: (opts) => create({ ...opts, frames: null }) }) }
}

test('both pages make one sound card and give the game the real player on it', async () => {
  for (const make of [cubby, browser]) {
    const { game, card, made } = withCard(withPrepare(make))
    assert.equal(made.length, 1); assert.equal(game.audio.context, card)
    await settle()
    assert.equal(card.state, 'running', 'sound starts with the game, before any press, where the browser allows it')
    assert.equal(card.record.nodes.filter(n => n.to.includes(card.destination)).length, 1)
  }
  assert.equal(browser().game.audio.context, undefined, 'a browser with no sound card gets the silent stand-in')
})

test('on both pages a browser that holds sound until a press gets it on the first press; leaving, Cubby stays silent and the browser page, which stays on its title, plays it', async () => {
  for (const make of [cubby, browser]) {
    const { game, card, key, allow } = withCard(withPrepare(make), { blocked: true })
    const tap = (code) => { key('keydown', code); game.tick(STEP); key('keyup', code); game.tick(STEP) }
    await settle()
    assert.equal(card.state, 'suspended', 'held shut by the browser')
    allow(); tap('KeyZ'); await settle()
    assert.equal(card.state, 'running', 'the first press opens it')
    tap('Enter'); tap('ArrowRight'); const mark = card.record.calls.length
    tap('KeyZ'); await settle(); game.tick(2000); await settle()
    assert.equal(game.state.quits, 1); assert.equal(game.state.screen, 'title')
    if (make === cubby) {
      assert.ok(!card.record.calls.slice(mark).includes('resume'), 'the press that leaves must not open the sound card: Cubby is going to its shelf')
      assert.equal(card.state, 'suspended')
    } else {
      assert.equal(card.state, 'running', 'nobody took the game away, so the title it is left on has its sound')
      assert.equal(game.audio.wanted, 'title', 'and its music is asked for again, from the beginning')
    }
  }
})

test('the browser page: a page around it that takes the game away (it cancels handheld:quit) gets silence, like Cubby', async () => {
  const { game, card, key, win } = withCard(withPrepare(browser))
  const dispatch = win.dispatchEvent; win.dispatchEvent = (event) => { dispatch(event); return event.type !== 'handheld:quit' } // false: cancelled
  const tap = (code) => { key('keydown', code); game.tick(STEP); key('keyup', code); game.tick(STEP) }
  await settle(); tap('KeyZ'); await settle()
  tap('Enter'); tap('ArrowRight'); tap('KeyZ'); await settle(); game.tick(2000); await settle()
  assert.equal(game.state.quits, 1); assert.equal(card.state, 'suspended')
})

test('?silent reaches the sound card on both pages; ?capture records on the browser page only', async () => {
  for (const make of [cubby, browser]) {
    const { game, card } = withCard(withPrepare(make), { search: '?silent' })
    assert.equal(game.audio.volume, 0); assert.equal(card.record.nodes.filter(n => n.to.includes(card.destination))[0].gain.value, 0)
  }
  const page = withCard(withPrepare(browser), { search: '?capture&bot' })
  assert.equal(page.game.state.capture, true); assert.equal(page.game.state.silent, false, 'a bot being recorded plays at the real volume')
  assert.equal(page.card.record.nodes.filter(n => n.to.includes(page.card.destination)).length, 0, 'nothing reaches the speakers')
  assert.equal(page.game.audio.stream, page.card.record.tap.stream)
  const onCubby = withCard(withPrepare(cubby), { search: '?capture' })
  assert.equal(onCubby.game.state.capture, false); assert.equal(onCubby.game.audio.stream, null)
  assert.doesNotMatch(read('kit/cubby.js'), /capture/, 'the Cubby page never reads the capture switch')
})

test('the recorder joins the sound stream and the canvas into one file, and refuses a page with no capture', async () => {
  const { game, canvas, win } = withCard(withPrepare(browser), { search: '?capture' })
  let recorder = null
  win.MediaStream = class { constructor (tracks) { this.tracks = tracks } }
  win.MediaRecorder = class {
    static isTypeSupported (type) { return type === 'video/webm' }
    constructor (stream, opts) { this.stream = stream; this.mimeType = opts.mimeType; recorder = this }
    start () { this.ondataavailable({ data: { size: 3, bytes: [1, 2, 3] } }) }
    stop () { this.onstop() }
  }
  win.Blob = class { constructor (chunks) { this.chunks = chunks } async arrayBuffer () { return Uint8Array.from(this.chunks.flatMap(c => c.bytes)).buffer } }
  win.btoa = (text) => Buffer.from(text, 'binary').toString('base64')
  canvas.captureStream = () => ({ getVideoTracks: () => ['the picture'] })
  const capture = attachCapture({ win, game, canvas })
  assert.equal(win.kitCapture, capture)
  assert.equal(capture.start(), 'video/webm')
  assert.deepEqual(recorder.stream.tracks, ['the mix', 'the picture'])
  assert.equal(await capture.stop(), Buffer.from([1, 2, 3]).toString('base64'))
  assert.equal(capture.part(0, 2), capture.base64.slice(0, 2)); assert.equal(capture.log, game.audio.log)
  const plain = withCard(withPrepare(browser))
  assert.throws(() => attachCapture({ win: plain.win, game: plain.game, canvas: plain.canvas }).start(), /capture/)
})
