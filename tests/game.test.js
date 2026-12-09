// This game's own tests. The kit's contract tests are in kit/tests/ and run with these.
import test from 'node:test'
import assert from 'node:assert/strict'
import { create } from '../kit/main.js'
import { memoryStore } from '../kit/save.js'
import { STEP } from '../kit/loop.js'
import { CONTENT } from '../src/content.js'

function play (opts = {}) {
  const game = create({ saves: memoryStore(), seed: 1, ...opts })
  game.start()
  const tap = (button) => { game.press(button); game.tick(STEP); game.release(button); game.tick(STEP) }
  return { game, tap }
}

test('a new game starts on the first row', () => {
  const { game, tap } = play()
  tap('a')
  assert.equal(game.state.play.row, CONTENT[0].id)
})

test('A finishes a row and saves it', () => {
  const saves = memoryStore(); const { game, tap } = play({ saves })
  tap('a'); tap('a')
  assert.deepEqual(saves.get('save').done, [CONTENT[0].id])
  assert.equal(game.state.play.row, CONTENT[1].id)
})
