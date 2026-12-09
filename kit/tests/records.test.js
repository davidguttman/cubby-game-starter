// Run records: every sitting leaves one, in the shape of cubby-run-record-v1, and nothing about
// keeping them can stop play.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parts } from '../main.js'
import { assemble } from '../runtime.js'
import { memoryStore } from '../save.js'
import { recordProblems } from '../records.js'
import { STEP } from '../loop.js'
import { tap, drive, flakyStore } from './stub.js'
import { next } from '../../tests/player.js'

const play = (store, opts = {}) => assemble(parts, { saves: store, seed: 7, frames: null, id: 'sample-game', now: () => 1700000000000, ...opts })
const rows = parts.content.CONTENT

// A game may end a sitting before its last row (a chapter, a season: A at its end goes to the title, and
// the title begins the next). Such a game is played sitting after sitting, until every row has been
// cleared or a sitting clears nothing new. A game that is one sitting is played once.
test('a game played to its end leaves one run record a sitting, each fitting the schema, with a level for every row between them', () => {
  const store = memoryStore(); const game = play(store)
  game.start(); game.tick(STEP)
  const started = new Set(); const cleared = new Set()
  for (let sitting = 1; sitting <= rows.length; sitting++) {
    drive(game, next); game.tick(STEP * 4)
    const runs = store.get('runs')
    assert.ok(Array.isArray(runs) && runs.length === sitting, 'one sitting, one record')
    const run = runs[runs.length - 1]; const before = cleared.size
    assert.deepEqual(recordProblems(run), [])
    assert.equal(run.game, 'sample-game'); assert.equal(run.version, parts.game.VERSION); assert.equal(run.outcome, 'complete')
    if (sitting === 1) assert.equal(run.resumed, false)
    for (const e of run.events) { if (e.k === 'level_start') started.add(e.level); if (e.k === 'level_end' && e.result === 'cleared') cleared.add(e.level) }
    if (cleared.size === rows.length || cleared.size === before) break
    // on to the next sitting: A at the end (once any ending scene has played) goes to the title
    for (let n = 0; n < 600 && game.state.screen !== 'title'; n++) { tap(game, 'a'); game.tick(STEP * 30) }
    if (game.state.screen !== 'title') break
  }
  for (const row of rows) {
    assert.ok(started.has(row.id), `no level_start for "${row.id}"`)
    assert.ok(cleared.has(row.id), `no cleared level_end for "${row.id}": the rules must announce kit.emit({ t: 'done', id })`)
  }
  assert.match(store.get('player'), /^[0-9a-f]{16}$/, 'the player is a random id, never a name')
})

test('pausing, leaving and coming back are in the record, and the second sitting says it was resumed', () => {
  const store = memoryStore(); const game = play(store)
  game.start(); game.tick(STEP); tap(game, 'a'); tap(game, next(game.state) || 'a')
  tap(game, 'start'); tap(game, 'b'); tap(game, 'start'); tap(game, 'right'); tap(game, 'a') // pause, carry on, pause, leave
  let runs = store.get('runs'); assert.equal(runs.length, 1)
  assert.deepEqual(recordProblems(runs[0]), []); assert.equal(runs[0].outcome, 'quit')
  assert.deepEqual(runs[0].events.filter(e => ['pause', 'resume'].includes(e.k)).map(e => e.k), ['pause', 'resume', 'pause'])
  tap(game, 'a'); game.tick(STEP * 4); game.stop()
  runs = store.get('runs'); assert.equal(runs.length, 2, 'a second sitting is a second record')
  assert.deepEqual(recordProblems(runs[1]), [])
  if (JSON.stringify(game.state.save) !== JSON.stringify(parts.game.newSave())) assert.equal(runs[1].resumed, true)
})

test('only the newest twenty records are kept', () => {
  const store = memoryStore(); const game = play(store)
  game.start(); game.tick(STEP)
  for (let i = 0; i < 23; i++) { tap(game, 'a'); tap(game, 'start'); tap(game, 'right'); tap(game, 'a') }
  assert.equal(store.get('runs').length, 20)
})

test('a store that refuses every write never stops play, and a record the rules get wrong is an error', () => {
  const store = flakyStore(); const game = play(store)
  game.start(); game.tick(STEP)
  assert.doesNotThrow(() => { tap(game, 'a'); tap(game, 'start'); tap(game, 'right'); tap(game, 'a'); tap(game, 'a'); game.tick(STEP * 10); game.sleep(); game.stop() })
  let kit = null
  const rules = { ...parts.game, createRules (k) { kit = k; return parts.game.createRules(k) } }
  const g = assemble({ ...parts, game: rules }, { saves: memoryStore(), seed: 7, frames: null }); g.start(); g.tick(STEP); tap(g, 'a')
  assert.throws(() => kit.record('whatever', {}), /a record is "attempt", "choice" or "game\.<name>"/)
  kit.record('attempt', { item: 'x', target: 'a', answer: 'b', ok: false }); kit.record('game.looked', { at: 'sky' })
  assert.deepEqual(recordProblems(g.records.current), [])
  assert.ok(g.records.current.events.some(e => e.k === 'attempt' && e.ok === false && Array.isArray(e.lessons)))
})
