// The rules. This file draws nothing and plays nothing: it changes state, asks for sounds by name
// (kit.sound) and announces what happened (kit.emit). The kit owns the title, the pause menu,
// leaving, saving and the buttons, and hands the rules what they need:
//   kit.save            the player's save (plain JSON); change it only inside kit.commit
//   kit.commit(change)  change the save and write it; false, and nothing changed, if the write failed
//   kit.sound(name) kit.track(name) kit.emit(event)
//   kit.clock kit.scenes kit.random   game time, scripted moments, the one source of chance
//   kit.record(kind, data)            a line in the run record: 'attempt', 'choice', 'game.<name>'
//   kit.down(button) kit.fence() kit.title()
import { CONTENT } from './content.js'

export const VERSION = '0.3.0' // drawn on the title by the kit; a test keeps it equal to the VERSION file
export const SAVE_VERSION = 1 // raise it when the save changes shape, and add tests/saves/v<old>.json

export function newSave () {
  return { v: SAVE_VERSION, done: [] } // ids of the content rows finished
}

// The one loader: any older or damaged save in, today's shape out (or null if nothing can be kept).
export function repair (raw) {
  const save = newSave()
  if (Array.isArray(raw.done)) save.done = CONTENT.map(row => row.id).filter(id => raw.done.includes(id))
  return save
}

export function createRules (kit) {
  let g = null
  const next = () => CONTENT.find(row => !kit.save.done.includes(row.id)) || null
  const here = () => CONTENT.find(row => row.id === g.row) || null
  // A row with `choose` picks one of its buttons by chance and shows it for `flash` ms (g.show).
  // After that it is hidden and must be remembered: it moves to g.secret, the one place the rules
  // keep what counts as right while the player must not be shown it (kit/tests/tells.test.js).
  const pose = (row, button = null) => {
    g.secret = null; g.show = null; g.left = 0
    if (row && row.choose) { g.show = button || row.choose[Math.floor(kit.random() * row.choose.length)]; g.left = row.flash }
  }
  const turn = () => { const row = next(); g.row = row ? row.id : null; g.ended = !row; pose(row) }
  // Nothing to do: say so, never stay silent. The view shakes, and a soft sound says no.
  const nope = (button) => { g.nope = kit.clock.now; kit.sound('nope'); kit.emit({ t: 'nope', button }) }
  const finish = (button) => {
    const id = g.row
    if (!kit.commit(save => { save.done.push(id) })) { nope(button); return } // saved before the payoff
    kit.sound('done'); kit.emit({ t: 'done', id })
    turn()
  }
  // A try at a row that hides a button. Wrong: it says no and the button is shown again.
  const guess = (row, button) => {
    if (!row.choose.includes(button)) { nope(button); return }
    const target = g.show || g.secret.button
    kit.record('attempt', { item: row.id, target, answer: button, ok: button === target })
    if (button !== target) { nope(button); pose(row, target); return }
    finish(button)
  }
  return {
    get state () { return g }, // plain data: the view draws it and tools read it
    begin () { g = { row: null, ended: false, nope: null, show: null, left: 0, secret: null }; turn(); kit.track('play') },
    press (button) {
      const row = here()
      if (row && row.choose) { guess(row, button); return }
      if (button !== 'a') { nope(button); return }
      if (g.ended) { kit.commit(save => { save.done = [] }); kit.title(); return } // play again from the start
      finish(button)
    },
    release (button) {},
    step (ms) { if (g.show && (g.left -= ms) <= 0) { g.secret = { button: g.show }; g.show = null } }
  }
}
