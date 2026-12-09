// Saves. One save per player, kept through the host's store (get, set, remove; plain JSON).
// Every save carries a version. One loader takes any older or damaged shape and returns today's,
// and a write that fails puts the game back as it was.
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const copy = (v) => JSON.parse(JSON.stringify(v))

// A store that lives in memory: for tests, and for test links that must not touch a player's save.
export function memoryStore (start = {}) {
  const kept = new Map(Object.entries(start).map(([k, v]) => [k, JSON.stringify(v)]))
  return {
    get: (key) => (kept.has(key) ? JSON.parse(kept.get(key)) : null),
    set: (key, value) => { kept.set(key, JSON.stringify(value)) },
    remove: (key) => { kept.delete(key) }
  }
}

export function createSaves ({ store, key = 'save', version, fresh, repair }) {
  if (!Number.isInteger(version) || version < 1) throw Error('SAVE_VERSION must be a whole number, 1 or more')
  // Any stored thing in, today's save out; null when nothing can be kept.
  function upgrade (raw) {
    if (!plain(raw)) return null
    const from = raw.v === undefined ? 1 : raw.v
    if (!Number.isInteger(from) || from < 1 || from > version) return null // newer than this build, or not a save
    let save = null
    try { save = repair(copy(raw), from) } catch (_) { return null }
    if (!plain(save)) return null
    save = copy(save); save.v = version
    return save
  }
  function write (save) {
    try { store.set(key, save); return true } catch (_) { return false }
  }
  return {
    key,
    version,
    fresh: () => { const save = copy(fresh()); save.v = version; return save },
    upgrade,
    // { save, had }: had is false for a new player (and for a save nothing could be kept from).
    load () {
      let raw = null
      try { raw = store.get(key) } catch (_) { raw = null }
      const save = raw === null || raw === undefined ? null : upgrade(raw)
      return save ? { save, had: true } : { save: this.fresh(), had: false }
    },
    write,
    // Change the save and write it. If the write fails the save object is put back as it was and
    // false comes back, so the game can skip the payoff.
    commit (save, change) {
      const before = JSON.stringify(save)
      let ok = false
      try { change(save); ok = write(save) } catch (_) { ok = false }
      if (!ok) { for (const k of Object.keys(save)) delete save[k]; Object.assign(save, JSON.parse(before)) }
      return ok
    },
    clear () { try { store.remove(key); return true } catch (_) { return false } }
  }
}
