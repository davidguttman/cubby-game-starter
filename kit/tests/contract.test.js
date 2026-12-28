// The contract every kit game keeps, checked on this game with no browser.
// Each test names the check it belongs to in the engine's check list.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, existsSync } from 'node:fs'
import { parts } from '../main.js'
import { assemble, SIZES, OLD_SIZES } from '../runtime.js'
import { safe, problem } from '../canvas.js'
import { STEP } from '../loop.js'
import { BUTTONS } from '../input.js'
import { memoryStore } from '../save.js'
import { audit, REQUIRED } from '../passwords.js'
import { versionLayout, contrast, LIGHT, DARK, VERSION_FORM } from '../title.js'
import { ROOT, read, same, stubCanvas, spyStore, flakyStore, tap, drive, watched } from './stub.js'
import { next } from '../../tests/player.js'

const manifest = JSON.parse(read('kit/manifest.json'))
const [W, H] = manifest.game.canvas
const G = parts.game
const WORDS = Object.keys(parts.passwords.PASSWORDS)
const MID = WORDS.find(word => !REQUIRED.includes(word) && word !== parts.content.CONTENT[0]?.id) || WORDS.find(word => !REQUIRED.includes(word))

function make (opts = {}, from = parts) {
  const canvas = stubCanvas(W, H)
  const game = assemble(from, { canvas, saves: memoryStore(), seed: 7, frames: null, ...opts })
  game.start()
  return { game, canvas }
}
// Everything about a state except the things that are meant to differ between two looks at it.
const still = (state) => { const { running, audio, held, fenced, ...rest } = state; return rest }
const few = (game, n = 6) => { for (let i = 0; i < n && !game.state.ended; i++) { const b = next(game.state); if (b) tap(game, b); else game.tick(STEP * 4) } }

// ---- check 2: pause, leaving, stop and wake, sleep, players

test('the title comes first, and A or Start begins the game', () => {
  for (const button of ['a', 'start']) {
    const { game } = make()
    assert.equal(game.state.screen, 'title')
    for (const other of ['up', 'down', 'left', 'right', 'b']) tap(game, other)
    assert.equal(game.state.screen, 'title', 'only A and Start leave the title')
    tap(game, button)
    assert.equal(game.state.screen, 'game'); assert.equal(game.state.paused, false)
  }
})

test('Start opens the pause menu; B, Start or the first sign carries on', () => {
  for (const back of ['b', 'start', 'a']) {
    const { game } = make(); game.jump('start')
    tap(game, 'start')
    assert.equal(game.state.paused, true); assert.equal(game.state.cursor, 0)
    tap(game, back)
    assert.equal(game.state.paused, false); assert.equal(game.state.screen, 'game')
  }
})

test('while the pause menu is up nothing moves, from any password', () => {
  for (const word of WORDS) {
    const { game } = make(); game.jump(word); few(game)
    if (game.state.screen !== 'game') continue
    tap(game, 'start')
    const before = still(game.state)
    assert.equal(before.paused, true, word)
    game.tick(10000)
    assert.deepEqual(still(game.state), before, `"${word}": ten seconds in the menu changed the game`)
    tap(game, 'b'); const t = game.state.time; game.tick(STEP * 3)
    assert.ok(game.state.time > t, 'and time runs again after carrying on')
  }
})

test('a button held through the pause menu does nothing until it is pressed again', () => {
  const seen = watched(parts); const { game } = make({}, seen.parts); game.jump('start')
  const count = (kind, button) => seen.calls.filter(([k, b]) => k === kind && b === button).length
  game.press('right'); game.tick(STEP)
  assert.equal(count('press', 'right'), 1)
  game.press('start'); game.tick(STEP)
  assert.equal(game.state.paused, true)
  assert.equal(count('release', 'right'), 1, 'the rules are told their button came up when the menu opens')
  game.release('start')
  game.press('a'); game.tick(STEP) // A on the first sign carries on, and stays held
  assert.equal(game.state.paused, false)
  game.tick(1000)
  assert.equal(count('press', 'a'), 0, 'the A that closed the menu must not reach the game')
  assert.equal(count('press', 'right'), 1, 'right, still held from before, must not fire again')
  game.release('a'); game.release('right'); game.tick(STEP)
  assert.equal(count('release', 'a'), 0); assert.equal(count('release', 'right'), 1)
  game.press('right'); game.tick(STEP)
  assert.equal(count('press', 'right'), 2, 'pressed again, it works')
})

test('leaving saves, shows a playable title, clears input, keeps sound off and tells the host once', () => {
  const store = memoryStore(); let quits = 0; let atQuit = null
  const { game } = make({ saves: store, onQuit: () => { quits++; atQuit = { audio: game.audio.state, log: game.audio.log.length, screen: game.state.screen } } })
  game.jump(MID); few(game, 3)
  const saved = game.state.save
  store.remove('save') // so the save found afterwards is the one leaving wrote
  game.press('right'); game.tick(STEP)
  tap(game, 'start'); const mark = game.audio.log.length
  tap(game, 'left'); assert.equal(game.state.cursor, 1) // right is still held, so left moves to the second sign
  game.press('a'); game.tick(STEP) // choose the leave sign, and keep A held
  assert.equal(quits, 1, 'the host is told once')
  assert.equal(atQuit.screen, 'title', 'the game is on its title before the host hears')
  assert.equal(atQuit.audio, 'suspended', 'sound is off when the host hears')
  assert.ok(!game.audio.log.slice(mark, atQuit.log).some(e => e.op === 'resume' || e.op === 'play' || e.op === 'track'), 'no sound is woken on the way out')
  assert.ok(game.audio.log.slice(mark, atQuit.log).some(e => e.op === 'stop'), 'what was sounding is dropped')
  assert.deepEqual(store.get('save'), saved, 'the save was written')
  assert.equal(game.state.screen, 'title'); assert.equal(game.state.paused, false)
  game.tick(3000)
  assert.equal(game.state.screen, 'title', 'the A that chose to leave must not start the game again')
  assert.equal(game.state.audio, 'suspended', 'sound stays off on the title')
  assert.ok(game.state.fenced.includes('a') && game.state.fenced.includes('right'), 'held buttons are fenced')
  game.release('a'); game.release('right')
  tap(game, 'a')
  assert.equal(game.state.screen, 'game', 'the title is playable')
  assert.deepEqual(game.state.save, saved, 'and the game carries on from the save')
  assert.equal(game.state.audio, 'running', 'the next press brings sound back')
  assert.equal(quits, 1); assert.equal(game.state.quits, 1)
  assert.equal(game.take().filter(e => e.t === 'quit').length, 1)
})

test('stop then wake carries on where it was; nothing moves while stopped', () => {
  const seen = watched(parts); const { game } = make({}, seen.parts); game.jump(MID); few(game, 3)
  const before = still(game.state)
  game.stop()
  assert.equal(game.state.running, false); assert.equal(game.state.audio, 'suspended')
  assert.equal(game.tick(5000), 0)
  const calls = seen.calls.length
  game.press('a'); game.tick(STEP) // pressed while stopped, and still down at the wake
  assert.deepEqual(still(game.state), before)
  game.start(); game.wake() // a host calls both
  assert.equal(game.state.running, true); assert.equal(game.state.audio, 'running')
  assert.deepEqual(game.state.play, before.play, 'the game wakes exactly where it stopped') // before any step: a game with a timer in its state moves on from here
  game.tick(STEP * 2)
  assert.equal(seen.calls.length, calls, 'a button pressed while stopped does nothing when the game wakes')
  assert.ok(game.state.time > before.time)
  game.release('a')
  // stopped with the menu up: it wakes with the menu up and the sound still off
  tap(game, 'start'); game.stop(); game.wake()
  assert.equal(game.state.paused, true); assert.equal(game.state.audio, 'suspended')
})

test('going to sleep saves', () => {
  const store = memoryStore(); const { game } = make({ saves: store }); game.jump(MID); few(game, 3)
  store.remove('save')
  assert.equal(game.sleep(), true)
  assert.deepEqual(store.get('save'), game.state.save)
})

test('a second player sees no save', () => {
  const first = make(); tap(first.game, 'a')
  const fresh = first.game.state
  const one = make(); one.game.jump('done'); few(one.game); one.game.sleep()
  const two = make(); tap(two.game, 'a')
  assert.deepEqual(still(two.game.state), still(fresh), 'another player\'s store is empty, so their game is new')
})
// A view may keep a title press for itself (titlePress): an attract reel goes back to its title card on the first press.
test('a title that keeps a press for itself still starts: A, and at most A again, however long the title has been up', () => {
  assert.ok(parts.draw.titlePress === undefined || typeof parts.draw.titlePress === 'function', 'titlePress is a function or left out')
  for (const wait of [0, 3000, 20000, 45000, 100000]) {
    const { game } = make()
    game.tick(wait); tap(game, 'a')
    if (game.state.screen === 'title') { assert.equal(typeof parts.draw.titlePress, 'function', 'only a view with titlePress may keep a press'); game.tick(STEP * 20); tap(game, 'a') }
    assert.equal(game.state.screen, 'game', `after ${wait} ms on the title`)
  }
})
test('a press the view keeps does not start the game, and is reported', () => {
  let keep = true; const seen = []
  const { game } = make({}, { ...parts, draw: { ...parts.draw, titlePress: (button) => { seen.push(button); return keep } } })
  tap(game, 'a'); tap(game, 'b')
  assert.equal(game.state.screen, 'title'); assert.deepEqual(seen, ['a', 'b'])
  keep = false; tap(game, 'b'); assert.equal(game.state.screen, 'title', 'a press not kept is the kit\'s again: B does not start')
  tap(game, 'a'); assert.equal(game.state.screen, 'game')
})

// ---- check 3 (the part that needs the game running): only the four controls

test('only the D-pad, A, B and Start reach the game', () => {
  const seen = watched(parts); const { game } = make({}, seen.parts)
  for (const button of ['x', 'y', 'l', 'r', 'select', 'exit', 'menu', 'A', 'Start', '', undefined, null, 4]) tap(game, button)
  assert.equal(game.state.screen, 'title', 'no other button leaves the title')
  game.jump('start'); const before = still(game.state)
  for (const button of ['x', 'y', 'l', 'r', 'select', 'exit', 'menu', 'A', 'Start', '', undefined, null, 4]) { game.press(button); game.release(button) }
  assert.deepEqual(seen.calls, [], 'no other button reaches the rules')
  assert.deepEqual(still(game.state), before)
  for (const button of BUTTONS.filter(b => b !== 'start')) {
    const mine = watched(parts); const g = make({}, mine.parts).game; g.jump('start'); g.press(button); g.release(button)
    assert.deepEqual(mine.calls, [['press', button], ['release', button]], `${button} reaches the rules, once down and once up`)
  }
})

// ---- check 4: the version

test('the version is the same in VERSION and in the code, and looks like 1.2.3', () => {
  assert.match(G.VERSION, VERSION_FORM)
  assert.equal(G.VERSION, read('VERSION').trim())
  assert.equal(make().game.version, G.VERSION)
})

// A game may leave the version off its title, but only by saying so: export const TITLE_VERSION = false.
const SHOWN = G.TITLE_VERSION !== false
const backed = (canvas, unit, cells) => cells.every(([cx, cy]) => canvas.rects.some(r => r.color === DARK && r.alpha === 1 && r.x === cx - unit && r.y === cy - unit && r.w === unit * 3 && r.h === unit * 3))

test('the title shows the version: small, bottom right of the safe middle, light inside a dark outline (or none, when the game says TITLE_VERSION = false)', () => {
  const { game, canvas } = make(); game.tick(STEP)
  const { unit, cells, x, y, w, h } = versionLayout(G.VERSION, W, H)
  assert.ok(G.TITLE_VERSION === undefined || typeof G.TITLE_VERSION === 'boolean', 'TITLE_VERSION is true, false or left out')
  if (!SHOWN) { assert.ok(!backed(canvas, unit, cells), 'the game said no version on the title, and one is drawn'); return }
  const light = canvas.rects.filter(r => r.color === LIGHT && r.w === unit && r.h === unit && r.alpha === 1)
  for (const [cx, cy] of cells) assert.ok(light.some(r => r.x === cx && r.y === cy), `the cell at ${cx},${cy} is lit`)
  assert.ok(cells.length >= G.VERSION.length * 3, 'every numeral is there')
  // drawn last, so nothing in the game's own title can cover it
  const tail = canvas.rects.slice(-cells.length)
  assert.ok(tail.every(r => r.color === LIGHT), 'the version is the last thing drawn on the title')
  // each lit cell sits on a dark square one cell bigger all round, drawn after the game's picture
  const from = canvas.rects.length - cells.length * 2
  for (const [cx, cy] of cells) assert.ok(canvas.rects.slice(from).some(r => r.color === DARK && r.alpha === 1 && r.x === cx - unit && r.y === cy - unit && r.w === unit * 3 && r.h === unit * 3))
  assert.ok(contrast(LIGHT, DARK) >= 7, 'light on dark is easy to read')
  assert.ok(Number.isInteger(unit) && unit >= 1 && h === 5 * unit, 'numerals are five game pixels tall at 120 high')
  const middle = safe(W, H)
  assert.ok(x - unit >= middle.x + middle.w / 2 && y - unit >= H / 2 && x + w + unit <= middle.x + middle.w && y + h + unit <= H, 'bottom right of the safe middle, so the old Buddy\'s crop keeps all of it')
})

test('the version is on the title every time the title comes back', () => {
  const { game, canvas } = make(); game.jump(MID); game.tick(STEP)
  tap(game, 'start'); tap(game, 'right'); tap(game, 'a')
  canvas.clear(); game.tick(STEP)
  const { unit, cells } = versionLayout(G.VERSION, W, H)
  if (!SHOWN) { assert.ok(!backed(canvas, unit, cells), 'the game said no version on the title, and one came back with it'); return }
  assert.equal(canvas.rects.filter(r => r.color === LIGHT).slice(-cells.length).length, cells.length)
})

// ---- check 5: the canvas

test('the canvas is 3:2 at the height of an old size (a game made before kit 0.10.0 may still be 4:3)', (t) => {
  const old = OLD_SIZES.some(([w, h]) => w === W && h === H)
  assert.ok(old || SIZES.some(([w, h]) => w === W && h === H), `${W}x${H} is not 720x480, 360x240, 270x180 or 180x120`)
  if (old) t.diagnostic(`warning: ${problem(W, H)}`)
  else assert.equal(W * 2, H * 3)
  for (const page of ['index.html', 'play.html']) assert.ok(read(page).includes(`<canvas id="screen" width="${W}" height="${H}">`), `${page} has the same canvas`)
  for (const [w, h] of [[240, 160], [214, 160], [300, 200], [240, 180]]) assert.throws(() => assemble(parts, { canvas: stubCanvas(w, h), saves: memoryStore(), frames: null }), /canvas must be/, `${w}x${h} is refused`)
})

// Both pages size the canvas from its own width and height. A page pinned to another shape (4:3 before kit 0.10.1)
// stretches the picture on a plain page and boxes it inside Cubby, so the new Buddy's 3:2 screen is never filled.
test('the pages show the canvas at its own shape, never stretched to another', () => {
  const same = (a, b) => Math.abs(a - b) < 1e-9
  for (const page of ['index.html', 'play.html']) {
    const css = [...read(page).matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n')
    const aspects = [...css.matchAll(/aspect-ratio\s*:\s*([\d.]+)\s*\/\s*([\d.]+)/g)]
    assert.ok(aspects.length, `${page} gives the canvas an aspect-ratio`)
    for (const [rule, a, b] of aspects) assert.ok(same(a / b, W / H), `${page}: "${rule}" is not the canvas's ${W}x${H}`)
    for (const [rule, a, b = 1] of css.matchAll(/\*\s*([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/g)) assert.ok(same(a / b, W / H), `${page}: "${rule}" sizes by another shape than ${W}x${H}`)
  }
  // The Cubby Buddy shell fits the canvas itself (contain/cover by shape, never stretched); a page forcing a fit would undo it.
  assert.doesNotMatch(read('index.html'), /object-fit/, 'index.html leaves the fit to the shell')
  const shellCss = read('kit/shell/src/shell.css')
  assert.match(shellCss, /\.cubby-screen>canvas\.cubby-content\{[^}]*object-fit:contain/, 'the shell shows the canvas whole')
  assert.doesNotMatch(shellCss, /object-fit:\s*fill/, 'the shell never stretches it')
  assert.match(shellCss, /aspect-ratio:var\(--cubby-screen-aspect\)/, 'the shell\'s screen has its panel\'s shape (3:2 on the new Buddy)')
})

test('the view is handed the safe middle: the centred 4:3 part of the canvas, the whole height', () => {
  let seen = null
  const spy = { ...parts, draw: { ...parts.draw, draw: (ctx, frame) => { seen = frame; parts.draw.draw(ctx, frame) } } }
  const { game } = make({}, spy); game.tick(STEP)
  assert.deepEqual({ ...seen.safe }, { ...safe(W, H) })
  const { x, y, w, h } = seen.safe
  assert.equal(y, 0); assert.equal(h, H); assert.equal(w * 3, h * 4); assert.equal(x * 2 + w, W, 'centred')
})

// ---- check 6: saves

const SAVES = new URL('tests/saves/', ROOT)
const fixtures = existsSync(SAVES) ? readdirSync(SAVES).filter(name => /^v\d+\.json$/.test(name)) : []

test('there is a saved game from every older save version, and each one loads and can be finished', () => {
  assert.ok(Number.isInteger(G.SAVE_VERSION) && G.SAVE_VERSION >= 1)
  for (let v = 1; v < G.SAVE_VERSION; v++) assert.ok(fixtures.includes(`v${v}.json`), `tests/saves/v${v}.json is missing: keep one save from every old version`)
  for (const name of fixtures) {
    const raw = JSON.parse(read('tests/saves/' + name)); const v = Number(name.slice(1, -5))
    assert.ok(v < G.SAVE_VERSION, `${name} is not older than SAVE_VERSION ${G.SAVE_VERSION}`)
    assert.equal(raw.v === undefined ? 1 : raw.v, v, `${name} must be a save as version ${v} wrote it`)
    const store = memoryStore({ save: raw }); const { game } = make({ saves: store })
    tap(game, 'a')
    assert.equal(game.state.save.v, G.SAVE_VERSION, `${name} comes up as today's version`)
    const fresh = make().game; tap(fresh, 'a')
    assert.notDeepEqual(game.state.save, fresh.state.save, `${name} must hold some progress, and the loader must keep it`)
    const again = make({ saves: memoryStore({ save: game.state.save }) }).game; tap(again, 'a')
    assert.deepEqual(again.state.save, game.state.save, `${name}: loading the upgraded save again changes nothing`)
    drive(game, next)
  }
})

test('a damaged save never stops the game: it loads as far as it can, or starts new', () => {
  for (const junk of [5, 'save', [], [1, 2], {}, { v: 999 }, { v: 'two' }, { v: 0 }, { v: G.SAVE_VERSION, done: 'x', found: 7, at: null }, { v: -1 }]) {
    const { game } = make({ saves: memoryStore({ save: junk }) })
    tap(game, 'a')
    assert.equal(game.state.screen, 'game', JSON.stringify(junk))
    assert.equal(game.state.save.v, G.SAVE_VERSION)
    drive(game, next)
  }
  const throws = { get () { throw Error('no storage') }, set () { throw Error('no storage') }, remove () {} }
  const { game } = make({ saves: throws }); tap(game, 'a')
  assert.equal(game.state.screen, 'game', 'a store that cannot be read gives a new game')
})

test('a saved game comes back exactly', () => {
  const store = memoryStore(); const one = make({ saves: store }).game
  tap(one, 'a'); few(one, 4); one.sleep()
  const kept = one.state.save
  const two = make({ saves: store }).game; tap(two, 'a')
  assert.deepEqual(two.state.save, kept)
})

test('a write that fails is rolled back: the game never gets ahead of its save', () => {
  const store = flakyStore(); const { game } = make({ saves: store })
  tap(game, 'a'); const start = game.state.save
  for (let n = 0; n < 300; n++) {
    const b = next(game.state); if (b) tap(game, b); else game.tick(STEP * 4)
    assert.deepEqual(game.state.save, start, 'the save in hand changed though nothing could be written')
    assert.equal(game.state.ended, false, 'the game went on to its end with nothing saved')
  }
  store.broken = false
  drive(game, next)
})

test('test links never touch the player\'s save', () => {
  const store = spyStore(memoryStore({ save: G.newSave() }))
  for (const word of WORDS) {
    const { game } = make({ saves: store, scratch: true })
    assert.equal(game.jump(word), true); drive(game, next)
    game.sleep(); game.stop(); game.wake()
    tap(game, 'start'); tap(game, 'right'); tap(game, 'a') // leave, if the game is still in play
    tap(game, 'a')
  }
  assert.deepEqual(store.calls, [], 'a test link read or wrote the save')
  assert.equal(make({ scratch: true, saves: null }).game.state.scratch, true)
  for (const [name, value] of [['silent', true], ['capture', true], ['seed', 99]]) {
    const spy = spyStore(); const g = assemble(parts, { saves: spy, frames: null, [name]: value }); g.start(); g.tick(1000)
    assert.deepEqual(spy.calls, [], `${name} alone must not touch the save`)
  }
})

// ---- check 7: passwords

test('the passwords are start, done, a word for the middle and one for every content row', () => {
  assert.deepEqual(audit(parts.passwords.PASSWORDS, parts.content.CONTENT), [])
  assert.deepEqual([...make().game.passwords], WORDS)
})

test('every password gives a legal state and replaces the save', () => {
  for (const word of WORDS) {
    const store = memoryStore({ save: { v: G.SAVE_VERSION, junk: true } }); const { game } = make({ saves: store })
    assert.equal(game.jump(word), true, word)
    assert.equal(game.state.screen, 'game'); assert.equal(game.state.paused, false)
    const save = game.state.save
    assert.equal(save.v, G.SAVE_VERSION)
    assert.deepEqual(store.get('save'), save, `"${word}" replaces the save`)
    const again = make({ saves: store }).game; tap(again, 'a')
    assert.deepEqual(again.state.save, save, `"${word}": the loader accepts the state as it is`)
    const twice = make().game; twice.jump(word)
    assert.deepEqual(twice.state.save, save, `"${word}" always means the same state`)
  }
  const fresh = make().game; tap(fresh, 'a'); const start = make().game; start.jump('start')
  assert.deepEqual(start.state.save, fresh.state.save, '"start" is a new game')
  assert.equal(start.state.ended, false, '"start" is not the end')
  const done = make().game; done.jump('done'); done.tick(STEP * 4)
  assert.equal(done.state.ended, true, '"done" is the finished game')
  assert.notDeepEqual(done.state.save, start.state.save, '"done" holds a finished save')
})

test('the scripted player reaches the end from every password', () => {
  for (const word of WORDS) {
    const { game } = make(); game.jump(word)
    try { drive(game, next) } catch (error) { assert.fail(`from "${word}": ${error.message}`) }
    assert.equal(game.state.ended, true)
  }
})

test('a word that is not a password changes nothing', () => {
  const store = spyStore(); const { game } = make({ saves: store }); const before = game.state
  for (const word of ['', 'nope', 'constructor', '__proto__', 'toString', null, undefined, 7]) assert.equal(game.jump(word), false, String(word))
  assert.deepEqual(game.state, before); assert.deepEqual(store.calls, [])
  assert.equal(game.jump(' Start '), true, 'case and spaces do not matter')
})

// ---- the whole game, with no browser

test('the game runs from the title to its end in a bounded number of steps, and draws every frame', () => {
  const { game, canvas } = make(); game.tick(STEP)
  let frames = 0
  const moves = drive(game, next, { each: () => { frames++; assert.ok(canvas.ops.length > 0, 'something is drawn'); canvas.clear() } })
  assert.ok(moves > 0 && frames > 0)
  assert.equal(game.state.ended, true)
  assert.ok(game.take().some(e => e.t === 'begin'))
  assert.equal(canvas.calls.fillText, undefined)
})

test('the same seed gives the same game', () => {
  const run = (seed) => { const { game } = make({ seed }); const seen = []; drive(game, next, { each: (s) => seen.push(JSON.stringify(s.play)) }); return seen.join('\n') }
  assert.equal(run(11), run(11))
})

test('content rows have an id that can be a password, and use only the allowed buttons', () => {
  const rows = parts.content.CONTENT
  assert.ok(Array.isArray(rows) && rows.length >= 1)
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length, 'ids are unique')
  for (const row of rows) {
    assert.match(row.id, /^[a-z0-9][a-z0-9-]*$/)
    assert.ok(!REQUIRED.includes(row.id), `"${row.id}" is a reserved password`)
    assert.ok(Array.isArray(row.uses) && row.uses.length && row.uses.every(b => BUTTONS.includes(b)), `row "${row.id}" lists the buttons it uses`)
  }
})
