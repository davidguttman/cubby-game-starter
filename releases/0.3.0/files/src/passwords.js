// Passwords: a word after # in the address opens the game at that point and replaces the save.
// Each word builds its save from a fresh one with the game's own rules, so it is always a state the
// game can really reach. Needed: start, done, and one word per content row.
import { CONTENT } from './content.js'

const after = (n) => (save) => { save.done = CONTENT.slice(0, n).map(row => row.id); return save }

export const PASSWORDS = {
  start: after(0),
  ...Object.fromEntries(CONTENT.map((row, n) => [row.id, after(n)])),
  done: after(CONTENT.length)
}
