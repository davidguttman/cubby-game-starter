// The view. It reads a frame and paints it; it changes nothing.
//   frame.screen   'title' or 'game'        frame.play    the rules' state (null on the title)
//   frame.W .H     the canvas size          frame.save    the player's save
//   frame.time     game time in ms          frame.events  what the rules announced since the last frame
//   frame.hint     { row, target } while a hint is due, else null (kit/hints.js)     frame.art  the pictures
// The kit draws the version on the title and the pause menu on top of whatever this paints.
// Every picture comes from art/ by name: nothing here draws a shape of its own.
import { CONTENT } from './content.js'

const FOOT = 206 // the path's line in game pixels: every lantern post stands on it
const BODY = 20 // from a post's foot to the middle of its lantern
const GAP = 96 // between lanterns
const xOf = (n, W) => Math.round(W / 2 - BODY + (n - (CONTENT.length - 1) / 2) * GAP)

export function draw (ctx, frame) {
  const { W, art } = frame
  if (frame.screen === 'title') { art.picture(ctx, 'title'); return }
  art.picture(ctx, 'ground')
  const done = frame.save.done
  // A press with nothing to do shakes the lanterns for a moment: "no" without a word.
  const since = frame.play.nope === null ? Infinity : frame.time - frame.play.nope
  const shake = since < 200 ? (Math.floor(since / 50) % 2 ? -2 : 2) : 0
  CONTENT.forEach((row, n) => {
    const lit = done.includes(row.id)
    // Only the lantern waiting for the player moves: a slow sway.
    const sway = !lit && frame.play.row === row.id ? Math.round(Math.sin(frame.time / 260)) : 0
    art.draw(ctx, lit ? row.lit : 'lantern-off', xOf(n, W) + shake + sway, FOOT)
  })
  // The side to remember, while the rules show it. Once it is hidden (play.secret) both sides are
  // drawn alike: nothing here may depend on what the secret is, unless the kit says a hint is due.
  const side = frame.play.show || (frame.play.secret ? (frame.hint && frame.hint.target === 'answer' ? frame.play.secret.button : 'both') : null)
  if (side) {
    const n = CONTENT.findIndex(row => row.id === frame.play.row); const x = xOf(n, W)
    const bob = Math.round(Math.sin(frame.time / 180) * 2)
    for (const s of ['left', 'right']) {
      if (side === s || side === 'both') art.draw(ctx, side === 'both' ? 'sparkle' : 'firefly', x + BODY + (s === 'left' ? -44 : 44), FOOT - 42 + bob, { from: 'middle' })
    }
  }
  // The hint, when the kit says one is due: a sparkle blinking under the lantern to act on. No words.
  if (frame.hint) {
    const n = CONTENT.findIndex(row => row.id === frame.hint.row)
    if (Math.floor(frame.time / 300) % 2) art.draw(ctx, 'sparkle', xOf(n, W) + BODY, FOOT + 10, { from: 'middle' })
  }
  // The end: fireflies drift over the lit path.
  if (frame.play.ended) {
    for (let i = 0; i < 6; i++) {
      const t = frame.time / 900 + i * 1.7
      art.draw(ctx, 'firefly', Math.round(W / 2 + Math.sin(t) * 120), Math.round(FOOT - 70 + Math.cos(t * 1.3) * 30), { from: 'middle' })
    }
  }
}
