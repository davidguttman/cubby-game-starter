// Run records: one record for each sitting, in the shape of cubby-run-record-v1
// (cubby-curriculum/telemetry/run-record.schema.json). What was asked, what was answered, how long
// it took, which hints showed, where the sitting ended. Kept on the device through the host's
// store under "runs" (the newest `keep` of them); a write that fails is dropped and play goes on.
// Nothing is sent anywhere: upload waits for a Cubby API that does not exist yet.
//
// The kit writes the common events itself: level_start and level_end as the content row changes,
// pause, resume, sleep, wake, hint, and how the sitting ended. The rules add their own:
//   kit.record('attempt', { item, target, answer, ok })   one try at one thing (ms, lessons and hinted are filled in)
//   kit.record('choice', { offered, took })
//   kit.record('game.watered', { ... })                            anything else, under game.<name>
const KINDS = /^(attempt|choice|game\.[a-z0-9_-]+)$/
const RESULT = { complete: 'cleared', quit: 'quit', lost: 'lost', sleep: 'quit', interrupted: 'quit' }

export function createRecords ({ store = null, game = 'game', version = '0.0.0', now = () => 0, random = Math.random, lessons = {}, keep = 20 } = {}) {
  let run = null; let ms = 0; let level = null; let since = 0
  const hex = (n) => Array.from({ length: n }, () => Math.floor(random() * 16).toString(16)).join('')
  const read = (key) => { try { return store ? store.get(key) : null } catch (_) { return null } }
  const write = (key, value) => { try { if (store) store.set(key, value); return true } catch (_) { return false } }
  const player = () => { let id = read('player'); if (typeof id !== 'string' || !id) { id = hex(16); write('player', id) } return id }
  const push = (k, more = {}) => { if (run) run.events.push({ t: Math.round(ms), k, ...more }) }
  function save () {
    if (!run) return
    const all = read('runs'); const list = (Array.isArray(all) ? all : []).filter(r => r && r.run !== run.run)
    list.push(JSON.parse(JSON.stringify(run)))
    write('runs', list.slice(-keep))
  }
  return {
    get current () { return run },
    all: () => { const all = read('runs'); return Array.isArray(all) ? all : [] },
    begin ({ resumed = false, mode = 'play' } = {}) {
      if (run) this.end('interrupted')
      ms = 0; level = null; since = 0
      run = { v: 1, game, version, run: hex(12), player: player(), mode, resumed: !!resumed, start: Math.round(now()), outcome: 'interrupted', events: [] }
    },
    tick (step) { if (run) ms += step },
    // The content row the player is on; null between rows. A change closes one level and opens the next.
    level (id, result = null) {
      if (!run || id === level) return
      if (level !== null) push('level_end', { level, result: result || 'quit', ms: Math.round(ms - since) })
      level = id; since = ms
      if (id !== null) { push('level_start', { level: id }); run.at = { level: id } }
    },
    cleared (id) { if (run && level === id) { push('level_end', { level: id, result: 'cleared', ms: Math.round(ms - since) }); level = null } },
    event (k, more = {}) { push(k, level !== null && more.level === undefined ? { level, ...more } : more) },
    // From the rules. An attempt is stamped with the row, its lesson and how long it took.
    record (k, more = {}) {
      if (!KINDS.test(k)) throw Error(`kit.record("${k}"): a record is "attempt", "choice" or "game.<name>"`)
      if (!run) return
      if (k === 'attempt') push(k, { level: level ?? 'none', lessons: [lessons[level] || 'none'], item: null, target: null, answer: null, ok: false, hinted: false, ms: Math.round(ms - since), ...more })
      else push(k, { ...(level !== null ? { level } : {}), ...more })
    },
    // Written to the store without ending the sitting: on sleep, on a hidden page.
    keep () { if (run) { run.end = Math.round(now()); save() } },
    end (outcome) {
      if (!run) return
      if (level !== null) { push('level_end', { level, result: RESULT[outcome] || 'quit', ms: Math.round(ms - since) }); level = null }
      run.outcome = outcome; run.end = Math.round(now()); save(); run = null
    }
  }
}

// Everything wrong with a record against cubby-run-record-v1, as plain sentences; none means it fits.
export function recordProblems (r) {
  const out = []; const need = (ok, text) => { if (!ok) out.push(text) }
  if (!r || typeof r !== 'object') return ['not a record']
  for (const key of ['v', 'game', 'version', 'run', 'player', 'mode', 'resumed', 'start', 'outcome', 'events']) need(key in r, `no "${key}"`)
  for (const key of Object.keys(r)) need(['v', 'game', 'version', 'run', 'player', 'mode', 'resumed', 'start', 'end', 'outcome', 'at', 'events', 'summary'].includes(key), `"${key}" is not part of a record`)
  need(r.v === 1, 'v must be 1'); need(/^[a-z0-9-]+$/.test(r.game || ''), 'game must be an id'); need(/^\d+\.\d+\.\d+$/.test(r.version || ''), 'version must be like 1.2.3')
  need(typeof r.run === 'string' && typeof r.player === 'string', 'run and player are strings'); need(['play', 'replay', 'free'].includes(r.mode), 'mode'); need(typeof r.resumed === 'boolean', 'resumed')
  need(Number.isInteger(r.start), 'start is a whole number'); need(r.end === undefined || Number.isInteger(r.end), 'end is a whole number'); need(['complete', 'quit', 'lost', 'sleep', 'interrupted'].includes(r.outcome), 'outcome')
  for (const [i, e] of (Array.isArray(r.events) ? r.events : []).entries()) {
    const at = `event ${i}`
    need(Number.isInteger(e.t) && e.t >= 0, `${at}: t`); need(/^(level_start|level_end|attempt|choice|hint|pause|resume|sleep|wake|menu|game\.[a-z0-9_-]+)$/.test(e.k || ''), `${at}: k "${e.k}"`)
    if (e.k === 'attempt') { for (const key of ['level', 'lessons', 'item', 'target', 'answer', 'ok', 'ms', 'hinted']) need(key in e, `${at}: an attempt needs "${key}"`); need(Array.isArray(e.lessons) && e.lessons.length >= 1, `${at}: lessons`); need(typeof e.ok === 'boolean' && typeof e.hinted === 'boolean', `${at}: ok and hinted`) }
    if (e.k === 'choice') { for (const key of ['level', 'offered', 'took']) need(key in e, `${at}: a choice needs "${key}"`) }
    if (e.k === 'level_start') need('level' in e, `${at}: level`)
    if (e.k === 'level_end') { need('level' in e && 'result' in e, `${at}: level and result`); need(['cleared', 'quit', 'lost'].includes(e.result), `${at}: result`) }
    if (e.k === 'hint') { need('level' in e && 'kind' in e, `${at}: level and kind`); need(['idle', 'after-miss', 'always'].includes(e.kind), `${at}: kind`) }
  }
  return out
}
