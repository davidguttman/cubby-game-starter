// Check 15: the game played many times by the simulated players in tests/sim.js meets the target
// numbers written there. A game whose numbers drift (a row nobody passes, a hint everybody needs,
// a sitting twice as long as meant) fails here and not in a child's hands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parts } from '../main.js'
import { assemble } from '../runtime.js'
import { simProblems, runSims, simLine } from './sims.js'
import * as sim from '../../tests/sim.js'

test('the sims have players and target numbers', () => {
  assert.deepEqual(simProblems(sim, parts.content.CONTENT), [])
})

test('the sims meet their targets', () => {
  if (simProblems(sim, parts.content.CONTENT).length) assert.fail('tests/sim.js is not ready (see the test before this one)')
  const missed = runSims(parts, assemble, sim).filter(r => !r.ok).map(simLine)
  assert.deepEqual(missed, [], 'change the game or, if the game is right, the target; run `kit sim` for every number')
})
