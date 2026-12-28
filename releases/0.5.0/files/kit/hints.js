// Hints. A content row may carry one:
//   hint: { after: 6000, target: 'a', stop: { clean: 2 } }
//   after    ms with no press on that row before the hint shows
//   target   what to point at: a button, or a name the view understands
//   stop     when the hint is retired for good: once the row has been finished `clean` times with
//            no hint showing. A hint with no stop condition is refused: one shipped that never stopped.
// A game may also name hints that wait on a situation instead of a row, beside CONTENT in src/content.js:
//   export const HINTS = { spares: { after: 6000, target: 'spares', stop: { solved: 2 } } }
//   after    ms with no press while the situation holds before the hint shows
//   stop     retired for good once the player has got out of the situation `solved` times running
//            with no hint showing (a way out with the hint showing starts the count again)
// The rules say every step whether each one holds, kit.situation(name, true or false), and call
// kit.solved(name) when the player gets out of it. When it stops holding, its wait starts again.
// While a hint shows, the frame carries frame.hint = { row, target } and the view draws it; for a
// situation hint it also carries { situation: name, ms: how long it has been showing }. The kit never
// draws a hint itself. Any press hides it and starts the wait again. What each player has finished
// cleanly is kept in the host's store under "hints", beside the save. A trailer shows no hints.
export function hintProblems (rows, situations = {}) {
  const out = []
  const check = (h, say, stop, how) => {
    if (!h || typeof h !== 'object') { say('must be { after, target, stop }'); return }
    if (!(Number.isFinite(h.after) && h.after > 0)) say('needs "after": ms of waiting before it shows')
    if (typeof h.target !== 'string' || !h.target.trim()) say('needs "target": what it points at')
    if (!h.stop || !(Number.isInteger(h.stop[stop]) && h.stop[stop] >= 1)) say(`has no stop condition: stop: { ${stop}: N } retires it after N ${how} with no hint`)
  }
  const ids = new Set()
  for (const row of rows || []) {
    ids.add(row.id)
    if (row.hint === undefined) continue
    check(row.hint, (what) => out.push(`row "${row.id}": its hint ${what}`), 'clean', 'finishes')
  }
  if (situations === null || typeof situations !== 'object') { out.push('HINTS must be { name: { after, target, stop } }'); return out }
  for (const [name, h] of Object.entries(situations)) {
    const say = (what) => out.push(`the "${name}" hint ${what}`)
    if (ids.has(name)) say('has the name of a row: name it for its situation')
    check(h, say, 'solved', 'ways out')
  }
  return out
}

export function createHints ({ rows = [], situations = {}, store = null, off = false, shown = null } = {}) {
  const problems = hintProblems(rows, situations)
  if (problems.length) throw Error('src/content.js: ' + problems.join('; '))
  const hints = Object.fromEntries(rows.filter(row => row.hint).map(row => [row.id, row.hint]))
  const read = () => { try { const v = store ? store.get('hints') : null; return v && typeof v === 'object' ? v : {} } catch (_) { return {} } }
  const write = (v) => { try { if (store) store.set('hints', v) } catch (_) {} }
  let row = null; let idle = 0; let showed = false; let showing = false; let showedHere = false
  // One per situation hint: whether it holds now, ms of it with no press, showing now and for how long, shown in this spell of it.
  const live = Object.fromEntries(Object.keys(situations).map(name => [name, { holds: false, idle: 0, showing: false, ms: 0, showed: false }]))
  const key = (name) => '@' + name // kept beside the rows' counts; no hint is named like a row
  const retired = (id) => {
    if (hints[id]) return (read()[id] || 0) >= hints[id].stop.clean
    if (live[id]) return (read()[key(id)] || 0) >= situations[id].stop.solved
    return true
  }
  const known = (name) => { if (!live[name]) throw Error(`Unknown hint "${name}": add it to HINTS in src/content.js`); return live[name] }
  const calm = (s) => { s.idle = 0; s.showing = false; s.ms = 0 }
  return {
    // The row the player is on (null between rows).
    at (id) {
      if (id !== row) { row = id; idle = 0; showed = false; showing = false; showedHere = false; for (const s of Object.values(live)) { calm(s); s.showed = false } }
    },
    press () { idle = 0; showing = false; for (const s of Object.values(live)) calm(s) },
    // From the rules, every step: whether this situation holds now.
    situation (name, holds) {
      const s = known(name)
      if (!holds && s.holds) { calm(s); s.showed = false }
      s.holds = !!holds
    },
    // From the rules: the player got out of the situation. With no hint shown in it, that counts towards retiring it.
    solved (name) {
      const s = known(name)
      const all = read(); all[key(name)] = s.showed ? 0 : (all[key(name)] || 0) + 1; write(all)
      calm(s); s.showed = false
    },
    tick (ms) {
      if (off || row === null) return
      for (const [name, s] of Object.entries(live)) {
        if (!s.holds) continue
        if (s.showing) { s.ms += ms; continue }
        s.idle += ms
        if (s.idle >= situations[name].after && !retired(name)) { s.showing = true; s.showed = true; s.ms = 0; showedHere = true; if (shown) shown(row, name) }
      }
      if (!hints[row] || showing) return
      idle += ms
      if (idle >= hints[row].after && !retired(row)) { showing = true; showed = true; if (shown) shown(row) }
    },
    // The row was finished: a finish with no hint counts towards retiring it; one with a hint starts the count again.
    cleared (id) {
      if (!hints[id]) return
      const all = read(); all[id] = id === row && showed ? 0 : (all[id] || 0) + 1; write(all)
      if (id === row) { showed = false; showing = false; idle = 0 }
    },
    // A hint (the row's own or a situation's) has shown on this row since the player came to it.
    get showed () { return showed || showedHere },
    get current () {
      if (row === null) return null
      for (const [name, s] of Object.entries(live)) if (s.showing) return { row, target: situations[name].target, situation: name, ms: s.ms }
      return showing ? { row, target: hints[row].target } : null
    },
    retired
  }
}
