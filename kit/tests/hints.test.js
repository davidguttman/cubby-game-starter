// Check 11, the part every game shares: a hint shows after its wait, any press hides it, it is retired
// for good once the row has been finished cleanly as often as its stop condition says, and a trailer
// shows none. A hint with no stop condition cannot be loaded at all. The same for situation hints
// (HINTS in src/content.js): they wait only while their situation holds and retire on ways out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parts } from '../main.js'
import { assemble } from '../runtime.js'
import { memoryStore } from '../save.js'
import { hintProblems, createHints } from '../hints.js'
import { STEP } from '../loop.js'
import { tap, drive } from './stub.js'
import { next } from '../../tests/player.js'

const rows = parts.content.CONTENT; const hinted = rows.filter(row => row.hint)
const play = (store, opts = {}) => { const g = assemble(parts, { saves: store, seed: 7, frames: null, ...opts }); g.start(); g.tick(STEP); return g }
const wait = (game, ms) => { for (let t = 0; t < ms; t += 100) game.tick(100) }

test('every hint has a wait, a target and a stop condition', () => {
  assert.deepEqual(hintProblems(rows, parts.content.HINTS === undefined ? {} : parts.content.HINTS), [])
  assert.throws(() => createHints({ rows: [{ id: 'x', hint: { after: 1000, target: 'a' } }] }), /has no stop condition/)
  assert.throws(() => createHints({ situations: { stuck: { after: 1000, target: 'a', stop: { clean: 2 } } } }), /has no stop condition: stop: \{ solved: N \}/)
  assert.throws(() => createHints({ rows: [{ id: 'x' }], situations: { x: { after: 1000, target: 'a', stop: { solved: 2 } } } }), /the name of a row/)
})

test('a hint shows only after its wait with no press, and any press hides it', () => {
  for (const row of hinted) {
    const game = play(memoryStore()); assert.ok(game.jump(row.id), `"${row.id}" is a password`); game.tick(STEP)
    assert.equal(game.hints.current, null, 'no hint the moment the row begins')
    wait(game, row.hint.after - 300); assert.equal(game.hints.current, null, `the hint for "${row.id}" showed before its wait was over`)
    wait(game, 600); assert.deepEqual(game.hints.current, { row: row.id, target: row.hint.target })
    assert.ok(game.records.current.events.some(e => e.k === 'hint' && e.level === row.id && e.kind === 'idle'), 'a hint that shows is in the run record')
    game.press('up'); game.tick(STEP); game.release('up'); game.tick(STEP)
    if (game.state.play && game.state.play.row === row.id) assert.equal(game.hints.current, null, 'a press hides the hint')
  }
})

test('a hint is retired for good once its row has been finished cleanly as often as its stop condition says', () => {
  for (const row of hinted) {
    const store = memoryStore()
    for (let n = 0; n < row.hint.stop.clean; n++) { // each time from the start, on the same device
      const game = play(store); game.jump('start'); drive(game, next); game.tick(STEP * 4)
      // a game of several sittings ends its first before a later row: that row is then played from its own word
      if (((store.get('hints') || {})[row.id] || 0) <= n) { game.jump(row.id); game.tick(STEP); drive(game, next); game.tick(STEP * 4) }
      game.stop()
    }
    const game = play(store); assert.ok(game.jump(row.id)); game.tick(STEP)
    assert.equal(game.hints.retired(row.id), true)
    wait(game, row.hint.after * 3); assert.equal(game.hints.current, null, `the hint for "${row.id}" still shows after ${row.hint.stop.clean} clean finishes: it would never stop`)
  }
})

test('a finish that needed the hint does not count towards retiring it', () => {
  for (const row of hinted) {
    const store = memoryStore(); const game = play(store); assert.ok(game.jump(row.id)); game.tick(STEP)
    wait(game, row.hint.after + 300); assert.ok(game.hints.current)
    drive(game, next); game.tick(STEP * 4)
    assert.equal((store.get('hints') || {})[row.id] || 0, 0)
  }
})

test('a trailer shows no hints', () => {
  for (const row of hinted) {
    const game = play(memoryStore(), { trailer: true }); assert.ok(game.jump(row.id)); game.tick(STEP)
    wait(game, row.hint.after * 3); assert.equal(game.hints.current, null)
  }
})

// Situation hints, on the hints module itself, so every game runs them whether or not it has one.
const SITUATION = { stuck: { after: 6000, target: 'help', stop: { solved: 2 } } }
const situated = (store = memoryStore(), opts = {}) => { const h = createHints({ rows: [{ id: 'one' }], situations: SITUATION, store, ...opts }); h.at('one'); return h }
const run = (h, ms, holds = true) => { for (let t = 0; t < ms; t += 100) { h.situation('stuck', holds); h.tick(100) } }

test('a situation hint waits only while its situation holds, and any press or the situation ending hides it', () => {
  const h = situated()
  run(h, 20000, false); assert.equal(h.current, null, 'it never shows while the situation does not hold')
  run(h, 5800); assert.equal(h.current, null, 'not before its wait')
  run(h, 200); assert.deepEqual(h.current, { row: 'one', target: 'help', situation: 'stuck', ms: 0 }); assert.ok(h.showed)
  run(h, 1000); assert.equal(h.current.ms, 1000, 'it says how long it has been showing')
  h.press(); assert.equal(h.current, null, 'a press hides it')
  run(h, 5800); assert.equal(h.current, null, 'and starts the wait again'); run(h, 400); assert.ok(h.current)
  run(h, 100, false); assert.equal(h.current, null, 'it goes when the situation does')
  assert.throws(() => h.situation('nothing', true), /Unknown hint/)
})

test('a situation hint retires once the player has got out of it as often as its stop says, running, with no hint', () => {
  const store = memoryStore(); let h = situated(store)
  run(h, 6500); assert.ok(h.current); h.press(); h.solved('stuck') // out of it, but with the hint: it does not count
  assert.equal(store.get('hints')['@stuck'], 0)
  run(h, 2000); h.press(); h.solved('stuck'); run(h, 100, false)
  assert.equal(h.retired('stuck'), false, 'one way out alone is not enough')
  h = situated(store); run(h, 6500); h.press(); h.solved('stuck') // one with the hint again: the count starts over
  run(h, 1000); h.press(); h.solved('stuck'); run(h, 1000); h.press(); h.solved('stuck')
  assert.equal(h.retired('stuck'), true)
  h = situated(store); run(h, 30000); assert.equal(h.current, null, 'retired for good, kept in the store beside the save')
})

test('a trailer shows no situation hint', () => {
  const h = situated(memoryStore(), { off: true }); run(h, 30000); assert.equal(h.current, null)
})
