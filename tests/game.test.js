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

// 3:2: the old Buddy crops the sides to the safe middle, so nothing a kid needs may be drawn outside it.
// The full-screen pictures (title, ground) fill the canvas on purpose; every sprite must sit inside SAFE.
test('every sprite on every screen stays inside the safe middle; the pictures fill the whole 3:2 canvas', async () => {
  const { assemble } = await import('../kit/runtime.js')
  const { parts } = await import('../kit/main.js')
  const { stubCanvas, drive } = await import('../kit/tests/stub.js')
  const { next } = await import('./player.js')
  const { CANVAS, SAFE, SPOTS } = await import('../src/layout.js')
  const [W, H] = CANVAS
  assert.equal(W * 2, H * 3, 'the canvas is 3:2')
  assert.deepEqual({ ...SAFE }, { x: (W - H * 4 / 3) / 2, y: 0, w: H * 4 / 3, h: H })
  for (const spot of SPOTS) assert.ok(spot.x >= SAFE.x && spot.x + spot.w <= SAFE.x + SAFE.w, `lantern ${spot.name} is in the middle`)
  let sprites = 0; let pictures = 0
  const { PASSWORDS } = await import('../src/passwords.js')
  for (const word of Object.keys(PASSWORDS)) {
    const canvas = stubCanvas(W, H)
    const game = assemble(parts, { canvas, saves: memoryStore(), seed: 3, frames: null })
    game.start(); game.tick(STEP); game.jump(word); game.tick(STEP)
    const look = () => {
      for (const op of canvas.ops.splice(0)) {
        if (op[0] !== 'drawImage') continue
        if (op.length >= 10) { // a sprite: image, sx, sy, sw, sh, dx, dy, dw, dh
          const [dx, dy, dw, dh] = op.slice(6, 10); sprites++
          assert.ok(dx >= SAFE.x && dx + dw <= SAFE.x + SAFE.w && dy >= 0 && dy + dh <= H, `${word}: a sprite at ${dx},${dy} ${dw}x${dh} is outside the safe middle ${SAFE.x}..${SAFE.x + SAFE.w}`)
        } else { pictures++; assert.equal(op[2], 0, 'a full-screen picture starts at the left edge') }
      }
    }
    drive(game, next, { each: look }); for (let i = 0; i < 40; i++) { game.tick(STEP * 5); look() } // the ending's fireflies
    game.press('start'); game.tick(STEP); look(); game.release('start'); game.tick(STEP); look() // the pause signs
  }
  assert.ok(sprites > 50 && pictures > 5, `drew ${sprites} sprites and ${pictures} pictures`)
})

test('every full-screen picture is painted at the canvas size, 3:2 edge to edge', async () => {
  const { readFileSync } = await import('node:fs')
  const { PICTURES } = await import('../src/art.js')
  const { CANVAS } = await import('../src/layout.js')
  for (const [name, file] of Object.entries(PICTURES)) {
    const png = readFileSync(new URL('../' + file, import.meta.url))
    const size = [png.readUInt32BE(16), png.readUInt32BE(20)]
    assert.deepEqual(size, CANVAS, `${name} (${file}) is ${size.join('x')}, not the ${CANVAS.join('x')} canvas`)
  }
})
