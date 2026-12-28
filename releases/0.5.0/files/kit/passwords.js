// Passwords. A word stands for a point in the game. The table maps each word to a function that
// builds the save for that point from the game's own rules (it is handed a fresh save), so a change
// to the game cannot leave a link pointing at a state that no longer exists.
export const REQUIRED = Object.freeze(['start', 'done'])
const WORD = /^[a-z0-9][a-z0-9-]*$/

export const tidy = (word) => String(word ?? '').trim().toLowerCase()

// The word after # in an address, or ''.
export function fromHash (hash) {
  const text = String(hash || '').replace(/^#/, '')
  try { return tidy(decodeURIComponent(text)) } catch (_) { return tidy(text) }
}

export function createPasswords (table, saves) {
  const has = (word) => Object.prototype.hasOwnProperty.call(table, word) && typeof table[word] === 'function'
  return {
    words: Object.freeze(Object.keys(table)),
    has: (word) => has(tidy(word)),
    // The save a word stands for, passed through the loader so it is always a legal one; null for an unknown word.
    resolve (word) {
      const w = tidy(word)
      if (!has(w)) return null
      return saves.upgrade(table[w](saves.fresh()))
    }
  }
}

// What is wrong with a table, as a list of sentences. Empty means fine.
export function audit (table, content = []) {
  const words = Object.keys(table); const wrong = []
  for (const w of REQUIRED) if (!words.includes(w)) wrong.push(`the password "${w}" is missing`)
  if (!words.some(w => !REQUIRED.includes(w))) wrong.push('there is no mid-game password')
  for (const w of words) {
    if (!WORD.test(w)) wrong.push(`"${w}" is not a plain lowercase word`)
    if (typeof table[w] !== 'function') wrong.push(`"${w}" is not a function that builds a save`)
  }
  for (const item of content) if (!words.includes(item.id)) wrong.push(`content item "${item.id}" has no password`)
  return wrong
}
