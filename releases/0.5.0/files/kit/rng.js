// The one source of chance. Give it a seed and every run can be replayed exactly.
export function rng (seed) {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// A seed from a word, so a named level or password always rolls the same way.
export function seedFrom (text) {
  let h = 2166136261
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) }
  return h >>> 0
}

export function pick (list, random) { return list[Math.floor(random() * list.length)] }

export function shuffle (list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const t = list[i]; list[i] = list[j]; list[j] = t
  }
  return list
}
