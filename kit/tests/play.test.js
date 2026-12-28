// Checks 10, 13 and 14, on this game with no browser:
//   every button, in every state the scripted player passes through, changes what is drawn or says "nope"
//   a clumsy player, pressing anything at any time, can never leave the game where it cannot be finished
//   a player who puts the controller down loses nothing
import test from 'node:test'
import assert from 'node:assert/strict'
import { parts } from '../main.js'
import { assemble } from '../runtime.js'
import { STEP } from '../loop.js'
import { BUTTONS } from '../input.js'
import { memoryStore } from '../save.js'
import { rng } from '../rng.js'
import { read, stubCanvas, tap, drive } from './stub.js'
import { next } from '../../tests/player.js'

const [W, H] = JSON.parse(read('kit/manifest.json')).game.canvas
const WORDS = Object.keys(parts.passwords.PASSWORDS)
const SAMPLES = 24 // states looked at per starting point
const WATCH = 12 // steps a press is given to show something

function make (word) {
  const canvas = stubCanvas(W, H)
  const game = assemble(parts, { canvas, saves: memoryStore(), seed: 7, frames: null })
  game.start(); game.tick(STEP)
  if (word) { game.jump(word); game.tick(STEP) }
  return { game, canvas }
}
const move = (game, button) => { if (button) tap(game, button); else game.tick(STEP * 4) }

// The scripted player's moves from a starting point to the end.
function path (word) {
  const { game } = make(word); const moves = []
  drive(game, (state) => { const b = next(state); moves.push(b); return b })
  return moves.slice(0, -1) // the last entry was the look at the ended state
}

// What is drawn and announced over the next few steps, with or without a press.
function watch (word, moves, button) {
  const { game, canvas } = make(word)
  for (const m of moves) move(game, m)
  canvas.clear(); game.take()
  if (button) game.press(button)
  for (let i = 0; i < WATCH; i++) { game.tick(STEP); if (i === 1 && button) game.release(button) }
  return { drawn: canvas.sig(), nope: game.take().some(e => e.t === 'nope') }
}

test('every button does something you can see, or says no, in every state on the way through', () => {
  const dead = []
  for (const word of [null, ...WORDS]) {
    const moves = path(word)
    const stride = Math.max(1, Math.ceil((moves.length + 1) / SAMPLES))
    for (let at = 0; at <= moves.length; at += stride) {
      const before = moves.slice(0, at); const quiet = watch(word, before, null)
      for (const button of BUTTONS) {
        const after = watch(word, before, button)
        if (after.drawn === quiet.drawn && !after.nope) dead.push(`${button} after ${at} moves from ${word || 'the title'}`)
      }
    }
  }
  assert.deepEqual(dead, [], 'a press that shows nothing: draw a response, or emit { t: "nope" } and shake')
})

test('every direction moves the hand on the pause menu: two signs, side by side or stacked', () => {
  const mid = WORDS[Math.floor(WORDS.length / 2)]
  for (const button of ['left', 'right', 'up', 'down']) {
    const { game } = make(mid); tap(game, 'start'); const before = game.state.cursor
    tap(game, button); assert.notEqual(game.state.cursor, before, `${button} did not move the hand`)
    tap(game, button); assert.equal(game.state.cursor, before, `${button} again did not move it back`)
  }
})

test('every button does something you can see, or says no, on the pause menu', () => {
  const dead = []
  for (const cursor of [0, 1]) {
    const open = cursor ? ['start', 'right'] : ['start']
    const mid = WORDS[Math.floor(WORDS.length / 2)]
    const quiet = watch(mid, open, null)
    for (const button of BUTTONS) { const after = watch(mid, open, button); if (after.drawn === quiet.drawn && !after.nope) dead.push(`${button} with the cursor on sign ${cursor}`) }
  }
  assert.deepEqual(dead, [])
})

// Presses A more than anything, and otherwise any button at all, sometimes held, sometimes waiting.
function clumsy (game, random, moves) {
  for (let n = 0; n < moves; n++) {
    const roll = random()
    if (roll < 0.45) tap(game, 'a')
    else if (roll < 0.9) {
      const button = BUTTONS[Math.floor(random() * BUTTONS.length)]
      if (random() < 0.2) { game.press(button); game.tick(STEP * Math.floor(1 + random() * 90)); game.release(button) } else tap(game, button)
    } else game.tick(STEP * Math.floor(1 + random() * 120))
  }
}

test('a clumsy player can never leave the game where it cannot be finished', () => {
  for (const word of [null, ...WORDS]) {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      for (const moves of [5, 25, 100, 400]) {
        const { game } = make(word)
        const where = `seed ${seed}, ${moves} clumsy moves from ${word || 'the title'}`
        try { clumsy(game, rng(seed * 7919 + moves), moves) } catch (error) { assert.fail(`${where}: the game threw: ${error.message}`) }
        try { drive(game, next) } catch (error) { assert.fail(`${where}: ${error.message}`) }
      }
    }
  }
})

test('pressing A at everything never gets stuck', () => {
  for (const word of [null, ...WORDS]) {
    const { game } = make(word)
    for (let n = 0; n < 300; n++) tap(game, 'a')
    try { drive(game, next) } catch (error) { assert.fail(`after 300 presses of A from ${word || 'the title'}: ${error.message}`) }
  }
})

test('a player who puts the controller down for five minutes loses nothing', () => {
  for (const word of WORDS) {
    const { game } = make(word); const before = JSON.stringify(game.state.save)
    for (let n = 0; n < 5 * 60 * 15; n++) game.tick(STEP * 4)
    assert.equal(game.state.screen, 'game', `from ${word}: still in the game`)
    assert.equal(JSON.stringify(game.state.save), before, `from ${word}: nothing was taken away while nobody played`)
    try { drive(game, next) } catch (error) { assert.fail(`after five idle minutes from ${word}: ${error.message}`) }
  }
})
