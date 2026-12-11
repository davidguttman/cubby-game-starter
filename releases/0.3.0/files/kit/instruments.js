// Code-made sound effects are small instruments, never beeps. Each strike is a few partials (sine
// waves at set ratios of the note) that start at once and die away, plus the knock of the mallet:
// a short burst of filtered noise. An effect is data in src/sounds.js:
//   { instrument: 'marimba', notes: [1, 3, 5] }             degrees of the game's scale, 1 is the root
//   { instrument: 'glock', notes: ['C6', 'G6'], gap: 0.1 }  or note names; they must be on the scale
//   { layers: [{ instrument, notes, delay }, ...] }         two instruments at once
//   { file: 'audio/moo.ogg' }                               a recording
// More fields on an effect or a layer: gain (1), gap (seconds between strikes, 0.08), octave (5),
// delay (seconds before the first strike, 0).
// The game names its key once, SCALE = { root: 'C', mode: 'pentatonic' }, taken from its music, so
// every effect lands on a note of the tune. Music itself is never written here: a track is a file.
//
// renderEffect() works the samples out directly, with no sound card. The player (audio.js) plays
// those same samples, and the reel (reel.js) measures them, so what is checked is what sounds.
import { rng } from './rng.js'

const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
export const MODES = Object.freeze({
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10]
})
export const MAX_NOTES = 12 // strikes in one effect; more than this is a tune, and tunes are files
export const MAX_SECONDS = 3 // the longest a code-made effect may last

// partials: [ratio of the note, level, seconds to die away]. knock: the noise of the strike.
// gain is the level of a strike at effect gain 1. low: notes under this many Hz ring a little longer.
export const INSTRUMENTS = Object.freeze({
  // a round fundamental, a quick partial two octaves up, the soft knock of the mallet
  marimba: { gain: 0.3, low: 520, partials: [[1, 1, 0.42], [4, 0.22, 0.07], [10, 0.05, 0.025]], knock: { level: 0.25, ring: 0.02, hz: 1200, q: 0.8 } },
  // harder and brighter, a partial a twelfth up, a shorter ring
  xylophone: { gain: 0.24, partials: [[1, 1, 0.22], [3, 0.35, 0.09], [6.2, 0.1, 0.04]], knock: { level: 0.3, ring: 0.012, hz: 3000, q: 1 } },
  // metal bars: partials that are not in tune with each other, a long shimmer
  glock: { gain: 0.16, partials: [[1, 1, 0.9], [2.76, 0.4, 0.45], [5.4, 0.2, 0.18], [8.9, 0.08, 0.07]] },
  // a plucked tine: warm, with a little click
  kalimba: { gain: 0.26, partials: [[1, 1, 0.6], [2, 0.18, 0.2], [5.8, 0.12, 0.03]], knock: { level: 0.15, ring: 0.008, hz: 4000, q: 2 } },
  // a woodblock: a hollow knock at the note
  block: { gain: 0.3, attack: 0.001, partials: [[1, 1, 0.06], [1.51, 0.4, 0.035]], knock: { level: 0.5, ring: 0.03, hz: 'note', q: 6, attack: 0.001 } },
  // a shaker: a soft rattle with no note of its own
  shaker: { gain: 0.12, pitched: false, partials: [], knock: { level: 1, ring: 0.07, hz: 5000, q: 0.7, kind: 'highpass', attack: 0.012 } }
})

const has = (table, name) => Object.prototype.hasOwnProperty.call(table, name)
const NOTE = /^([A-G])(#|b)?(\d)$/

// The steps of a scale above its root, in semitones, or null if the scale is not one.
export function scaleSteps (scale) {
  if (!scale || typeof scale !== 'object' || !NOTE.test(String(scale.root) + '0')) return null
  const steps = Array.isArray(scale.steps) ? scale.steps : MODES[scale.mode]
  if (!Array.isArray(steps) || !steps.length || steps.some(s => !Number.isInteger(s) || s < 0 || s > 11)) return null
  return [...new Set(steps)].sort((a, b) => a - b)
}
const rootOf = (scale) => { const m = NOTE.exec(scale.root + '0'); return SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) }

// A note as a MIDI number: 'C#5', or a scale degree counted from 1 at the root in the given octave
// (past the top of the scale it carries on into the next octave; 0 and below go down).
export function midiOf (note, scale, octave = 5) {
  if (typeof note === 'string') {
    const m = NOTE.exec(note)
    return m ? SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12 : null
  }
  const steps = scaleSteps(scale)
  if (!Number.isInteger(note) || !steps) return null
  const i = note - 1; const up = Math.floor(i / steps.length)
  return (octave + 1 + up) * 12 + rootOf(scale) + steps[i - up * steps.length]
}
export const hzOf = (midi) => 440 * Math.pow(2, (midi - 69) / 12)
// How far a pitch is from the nearest note of the scale, in cents (100 to a semitone).
export function centsOff (hz, scale) {
  const steps = scaleSteps(scale); const midi = 69 + 12 * Math.log2(hz / 440); const root = rootOf(scale)
  let best = Infinity
  for (const step of steps) { const d = ((midi - root - step) % 12 + 18) % 12 - 6; if (Math.abs(d) < Math.abs(best)) best = d }
  return best * 100
}

const instrumentOf = (layer) => (typeof layer.instrument === 'string' ? (has(INSTRUMENTS, layer.instrument) ? INSTRUMENTS[layer.instrument] : null) : layer.instrument)
export const isFile = (def) => !!def && typeof def === 'object' && typeof def.file === 'string'
export const layersOf = (def) => (Array.isArray(def.layers) ? def.layers : [def])
const ring = (inst, hz, n) => inst.partials[n][2] * (n === 0 && inst.low ? Math.min(1.4, inst.low / hz + 0.5) : 1)
const strikeSeconds = (inst, hz) => Math.max(0, ...inst.partials.map((p, n) => (inst.attack ?? 0.003) + ring(inst, hz, n)), inst.knock ? (inst.knock.attack ?? 0.002) + inst.knock.ring : 0)

// Every strike of an effect, in order: { at seconds, hz, level, instrument, note }.
export function strikesOf (def, scale) {
  const out = []
  for (const layer of layersOf(def)) {
    const inst = instrumentOf(layer); const gap = layer.gap ?? def.gap ?? 0.08
    layer.notes.forEach((note, n) => {
      const midi = midiOf(note, scale, layer.octave ?? def.octave ?? 5)
      out.push({ at: (layer.delay ?? 0) + n * gap, hz: hzOf(midi), midi, level: inst.gain * (layer.gain ?? 1) * (layer === def ? 1 : def.gain ?? 1), instrument: inst, voice: typeof layer.instrument === 'string' ? layer.instrument : 'own', note })
    })
  }
  return out
}
export const effectSeconds = (def, scale) => Math.max(0, ...strikesOf(def, scale).map(s => s.at + strikeSeconds(s.instrument, s.hz)))

// The knock: noise through one filter, loud at once and gone in a few hundredths of a second.
// The noise is the same every time, so an effect always renders to the same samples.
function knock (out, from, k, hz, level, rate) {
  const f = Math.min(k.hz === 'note' ? hz : k.hz, rate * 0.45); const attack = k.attack ?? 0.002
  const w = 2 * Math.PI * f / rate; const alpha = Math.sin(w) / (2 * k.q); const cos = Math.cos(w)
  const high = k.kind === 'highpass'
  const b0 = high ? (1 + cos) / 2 : alpha; const b1 = high ? -(1 + cos) : 0; const b2 = high ? (1 + cos) / 2 : -alpha
  const a0 = 1 + alpha; const a1 = -2 * cos; const a2 = 1 - alpha
  const noise = rng(20261122); let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0
  const n = Math.ceil((attack + k.ring) * rate)
  for (let i = 0; i < n && from + i < out.length; i++) {
    const x = noise() * 2 - 1; const t = i / rate
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
    x2 = x1; x1 = x; y2 = y1; y1 = y
    out[from + i] += y * level * k.level * (t < attack ? t / attack : Math.pow(10, -4 * (t - attack) / k.ring))
  }
}

// One strike added into out, starting at sample `from`. A partial rises in a few thousandths of a
// second and then falls away evenly (80 dB over its ring), which is what makes it sound struck.
export function strike (out, from, inst, hz, level, rate) {
  const attack = inst.attack ?? 0.003
  inst.partials.forEach(([ratio, vol], p) => {
    const f = hz * ratio; if (f >= rate * 0.45) return // too high for this sound card to carry
    const life = ring(inst, hz, p); const n = Math.ceil((attack + life) * rate); const w = 2 * Math.PI * f / rate
    for (let i = 0; i < n && from + i < out.length; i++) {
      const t = i / rate
      out[from + i] += level * vol * (t < attack ? t / attack : Math.pow(10, -4 * (t - attack) / life)) * Math.sin(w * i)
    }
  })
  if (inst.knock) knock(out, from, inst.knock, hz, level, rate)
}

// A whole effect as samples, one channel, at the given rate.
export function renderEffect (def, scale, rate = 44100) {
  const strikes = strikesOf(def, scale)
  const out = new Float32Array(Math.ceil(effectSeconds(def, scale) * rate) + 1)
  for (const s of strikes) strike(out, Math.round(s.at * rate), s.instrument, s.hz, s.level, rate)
  return out
}
// One strike of an instrument alone, for measuring what kind of sound it is.
export function renderStrike (inst, hz, rate = 44100) {
  const out = new Float32Array(Math.ceil(strikeSeconds(inst, hz) * rate) + 1)
  strike(out, 0, inst, hz, inst.gain, rate)
  return out
}

const ANY = { root: 'C', mode: 'major' } // stands in for a missing scale when an effect has no pitch
const PATH = /^(?![/.])(?!.*(\.\.|:|\\))[\w./ -]+\.\w+$/ // a file inside the game folder
function instrumentProblems (inst) {
  if (!inst || typeof inst !== 'object' || !Array.isArray(inst.partials) || !(inst.gain >= 0)) return 'is not an instrument: it needs gain and partials'
  if (inst.partials.some(p => !Array.isArray(p) || p.length !== 3 || p.some(v => !(v > 0)))) return 'has a partial that is not [ratio, level, seconds]'
  if (inst.knock && !(inst.knock.ring > 0 && inst.knock.q > 0 && inst.knock.level >= 0 && (inst.knock.hz === 'note' || inst.knock.hz > 0))) return 'has a knock that is not { level, ring, hz, q }'
  if (!inst.partials.length && !inst.knock) return 'makes no sound'
  return null
}

function layerProblem (layer, SCALE, steps) {
  if (!layer || typeof layer !== 'object') return 'has a layer that is not { instrument, notes }'
  const inst = instrumentOf(layer)
  if (typeof layer.instrument === 'string' && !inst) return `asks for the instrument "${layer.instrument}"; there are ${Object.keys(INSTRUMENTS).join(', ')}`
  if (instrumentProblems(inst)) return `has an instrument that ${instrumentProblems(inst)}`
  if (!Array.isArray(layer.notes) || !layer.notes.length) return 'has no notes'
  if (inst.pitched !== false && !steps) return 'needs the game\'s SCALE'
  const bad = layer.notes.find(n => midiOf(n, steps ? SCALE : ANY, 5) === null)
  if (bad !== undefined) return `has a note that is neither a scale degree nor a name like C5: ${JSON.stringify(bad)}`
  if (['gain', 'gap', 'delay'].some(k => layer[k] !== undefined && !(layer[k] >= 0))) return 'has a gain, gap or delay that is not a number'
  return null
}

// Everything wrong with the shape of src/sounds.js, as plain sentences; none means it can be played.
export function soundProblems ({ SOUNDS = {}, TRACKS = {}, SCALE = null } = {}) {
  const out = []; const steps = scaleSteps(SCALE)
  if (SCALE && !steps) out.push('SCALE must be { root: "C", mode: one of ' + Object.keys(MODES).join(', ') + ' }')
  for (const [name, def] of Object.entries(SOUNDS)) {
    const say = (what) => out.push(`sound "${name}" ${what}`)
    if (!def || typeof def !== 'object') { say('must be { instrument, notes } or { file }'); continue }
    if (isFile(def)) {
      if (!PATH.test(def.file)) say(`names a file outside the game folder: ${def.file}`)
      if (def.instrument || def.notes || def.layers) say('is both a file and an instrument: pick one')
      continue
    }
    if (def.loop) { say('loops: only music loops, and music is a file in TRACKS'); continue }
    const wrong = layersOf(def).map(layer => layerProblem(layer, SCALE, steps)).filter(Boolean)
    wrong.forEach(say)
    if (wrong.length) continue
    if (def.gain !== undefined && !(def.gain >= 0)) { say('has a gain that is not a number'); continue }
    const scale = steps ? SCALE : ANY
    const count = strikesOf(def, scale).length; const seconds = effectSeconds(def, scale)
    if (count > MAX_NOTES) say(`is a tune written in code (${count} notes; an effect has ${MAX_NOTES} at most): music is a file in TRACKS`)
    else if (seconds > MAX_SECONDS) say(`is a tune written in code (${seconds.toFixed(1)} s; an effect lasts ${MAX_SECONDS} s at most): music is a file in TRACKS`)
  }
  for (const [name, def] of Object.entries(TRACKS)) {
    if (def === null) continue
    const say = (what) => out.push(`track "${name}" ${what}`)
    if (!def || typeof def !== 'object' || def.notes || def.instrument || def.layers) say('is a tune written in code: a track is { file } or null')
    else if (typeof def.file !== 'string' || !PATH.test(def.file)) say('must name a file in the game folder, like audio/title.ogg')
    else if (def.gain !== undefined && !(def.gain >= 0)) say('has a gain that is not a number')
    else if (def.stems !== undefined) {
      if (!Array.isArray(def.stems) || !def.stems.length || def.stems.some(f => typeof f !== 'string' || !PATH.test(f))) say('has stems that are not a list of files in the game folder')
      else if (!(def.bar > 0) && !(Number.isInteger(def.bars) && def.bars > 0 && def.loopEnd > (def.loopStart || 0))) say('has stems but no bar length: give bar (seconds) or bars (how many in the loop)')
    }
  }
  return out
}

// Every file src/sounds.js names: the game must ship each one.
export function soundFiles ({ SOUNDS = {}, TRACKS = {} } = {}) {
  const tracks = Object.values(TRACKS).filter(isFile)
  return [...new Set([...Object.values(SOUNDS).filter(isFile).map(def => def.file), ...tracks.flatMap(def => [def.file, ...(Array.isArray(def.stems) ? def.stems : [])])])]
}
