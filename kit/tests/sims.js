// Sims (check 15). The game played many times by simulated players, and the numbers that come out
// held against the targets the game set for itself in tests/sim.js:
//   export const RUNS = 200                      games per player (each with its own seed)
//   export const PLAYERS = { careful: next, forgetful: (state, random) => button or null }
//   export const TARGETS = [{ what, player, measure, row?, stat?, min?, max? }]
//     measure  finished (1 or 0), ms (game time played), moves, attempts, misses, hints,
//              or a function of the run record that gives a number
//     row      count only what happened on this content row (attempts, misses, hints, ms)
//     stat     mean (the default), worst (the highest) or best (the lowest) over the runs
// The numbers come from the run records the kit keeps (records.js), so a sim reads what a real
// sitting would leave behind. Nothing here says a target is the right one: that is the designer's.
import { memoryStore } from '../save.js'
import { rng } from '../rng.js'
import { drive } from './stub.js'
import { STEP } from '../loop.js'

const MEASURES = {
  finished: (run) => (run.outcome === 'complete' ? 1 : 0),
  ms: (run, row) => (row ? run.events.filter(e => e.k === 'level_end' && e.level === row).reduce((a, e) => a + e.ms, 0) : (run.events.at(-1) || { t: 0 }).t),
  moves: (run) => run.moves,
  attempts: (run, row) => run.events.filter(e => e.k === 'attempt' && (!row || e.level === row)).length,
  misses: (run, row) => run.events.filter(e => e.k === 'attempt' && !e.ok && (!row || e.level === row)).length,
  hints: (run, row) => run.events.filter(e => e.k === 'hint' && (!row || e.level === row)).length
}
export const measures = Object.keys(MEASURES)

// Everything wrong with a tests/sim.js before a single game is played.
export function simProblems (sim, rows = []) {
  const out = []; const players = sim.PLAYERS || {}; const targets = sim.TARGETS
  if (!Object.keys(players).length) out.push('PLAYERS is empty: name at least one simulated player')
  if (!Array.isArray(targets) || !targets.length) return [...out, 'TARGETS is empty: a sim with no target numbers proves nothing']
  for (const [i, t] of targets.entries()) {
    const at = `target ${i + 1}${t && t.what ? ` ("${t.what}")` : ''}`
    if (!t || typeof t.what !== 'string' || !t.what.trim()) out.push(`${at}: say what it is for in "what"`)
    if (!t || typeof players[t.player] !== 'function') { out.push(`${at}: its player is not in PLAYERS`); continue }
    if (typeof t.measure !== 'function' && !MEASURES[t.measure]) out.push(`${at}: measure is one of ${measures.join(', ')}, or a function of the run record`)
    if (!Number.isFinite(t.min) && !Number.isFinite(t.max)) out.push(`${at}: needs a number, min or max`)
    if (t.row !== undefined && !rows.some(r => r.id === t.row)) out.push(`${at}: there is no content row "${t.row}"`)
    if (t.stat !== undefined && !['mean', 'worst', 'best'].includes(t.stat)) out.push(`${at}: stat is mean, worst or best`)
  }
  for (const name of Object.keys(players)) if (!targets.some(t => t && t.player === name && t.measure === 'finished')) out.push(`player "${name}" has no target for "finished": say how often this player must reach the end`)
  return out
}

// One player's games: the run record of each, with the number of moves it took.
export function playRuns (parts, assemble, player, runs, { max = 6000 } = {}) {
  const out = []
  for (let seed = 1; seed <= runs; seed++) {
    const store = memoryStore(); const random = rng(seed * 2654435761)
    const game = assemble(parts, { saves: store, seed, frames: null, id: 'sim' })
    game.start(); game.tick(STEP)
    let moves = 0
    try { moves = drive(game, (state) => player(state, random), { max }) } catch (_) { moves = max }
    game.tick(STEP * 4); game.stop()
    const run = game.records.all().at(-1) || { outcome: 'interrupted', events: [] }
    out.push({ ...run, moves })
  }
  return out
}

// Every target with its number: { what, player, value, min, max, ok }.
export function runSims (parts, assemble, sim) {
  const games = {}; const runs = sim.RUNS || 200
  return sim.TARGETS.map(t => {
    games[t.player] = games[t.player] || playRuns(parts, assemble, sim.PLAYERS[t.player], runs)
    const read = typeof t.measure === 'function' ? t.measure : MEASURES[t.measure]
    const values = games[t.player].map(run => Number(read(run, t.row)))
    const value = t.stat === 'worst' ? Math.max(...values) : t.stat === 'best' ? Math.min(...values) : values.reduce((a, b) => a + b, 0) / values.length
    const ok = Number.isFinite(value) && (t.min === undefined || value >= t.min) && (t.max === undefined || value <= t.max)
    return { what: t.what, player: t.player, measure: typeof t.measure === 'function' ? 'own' : t.measure, row: t.row || null, stat: t.stat || 'mean', runs, value, min: t.min, max: t.max, ok }
  })
}

const short = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(Math.abs(n) < 10 ? 2 : 0))
export const simLine = (r) => `${r.ok ? 'ok    ' : 'FAILED'} ${r.what}: ${short(r.value)} (${r.player}, ${r.stat} ${r.measure}${r.row ? ' on ' + r.row : ''} over ${r.runs} games; wanted ${r.min !== undefined ? 'at least ' + r.min : ''}${r.min !== undefined && r.max !== undefined ? ' and ' : ''}${r.max !== undefined ? 'at most ' + r.max : ''})`
