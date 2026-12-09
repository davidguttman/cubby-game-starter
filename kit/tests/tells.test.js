// Check 12, tells: before the player commits, the picture is the same whatever the right answer is.
// One game shipped for eight days with a green light on the right answer.
// The rules keep what counts as right in state.secret for as long as the player must not be shown
// it (null the rest of the time). The view may draw from it only while the kit says a hint is due
// (frame.hint). Not covered: an answer the rules keep somewhere else in their state, and sound.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parts } from '../main.js'
import { assemble } from '../runtime.js'
import { read, findTells } from './stub.js'
import { next } from '../../tests/player.js'

const size = JSON.parse(read('kit/manifest.json')).game.canvas
const found = findTells(parts, { assemble, size, next, words: [null, ...Object.keys(parts.passwords.PASSWORDS)] })

test('a game with right and wrong answers says what is hidden', () => {
  if (found.attempts === 0) return // no kit.record('attempt') anywhere on the way through: nothing to get wrong
  if (parts.game.NOTHING_HIDDEN === true) return // the rules say every answer is on screen the whole time (a number over a thing, say): there is nothing a picture could give away
  assert.ok(found.looked > 0, 'the rules record attempts but never set state.secret: keep what counts as right there while it is hidden, so the tells check can look')
  assert.deepEqual(found.alone, [], 'the answer never varies: draw it from kit.random, or the check cannot tell a tell from the picture')
})

test('the picture before a commit is the same whatever the answer is, outside a declared hint', () => {
  assert.deepEqual(found.tells, [], 'the view shows the answer: draw nothing from play.secret unless frame.hint is set')
})
