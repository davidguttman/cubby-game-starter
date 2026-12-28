// Buttons. A game hears press and release, once each, for the seven buttons below and nothing else.
// A button that is down when the screen changes (pause, title, a new mode) is fenced: it does nothing
// until it has been let go and pressed again.
export const BUTTONS = Object.freeze(['up', 'down', 'left', 'right', 'a', 'b', 'start'])
const ALLOWED = new Set(BUTTONS)

export function createInput () {
  const held = new Set() // down right now, as the host reports it
  const blocked = new Set() // down through a fence; ignored until released
  return {
    // True when this press should be acted on.
    press (button) {
      if (!ALLOWED.has(button)) return false
      if (held.has(button)) return false // no repeats: one press until the release
      held.add(button)
      return true
    },
    // True when the button was down and not fenced.
    release (button) {
      if (!held.delete(button)) return false
      return !blocked.delete(button)
    },
    fence () { for (const button of held) blocked.add(button) },
    down: (button) => held.has(button) && !blocked.has(button),
    get held () { return [...held] },
    get blocked () { return [...blocked] }
  }
}
