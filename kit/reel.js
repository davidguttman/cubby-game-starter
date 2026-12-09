// The sound reel: every code-made effect rendered to samples and measured, with no sound card and
// nothing played. Nobody here can hear, so these are filters: they catch an effect that is silent,
// clipped, far too quiet or loud, a bare tone, a flat beep or off the game's scale. They do not say
// whether it sounds good. Say "measured, not heard".
//   measure(samples, rate)   seconds, peak, loud (dB, the loudest tenth of a second), flat
//   lines(samples, rate)     how many separate pitches or bands the first moment of a strike holds
//   pitch(samples, rate)     the strongest pitch, in Hz
//   reel(sounds, scale)      one row per effect, with the flags it earned
import { renderEffect, renderStrike, strikesOf, centsOff, isFile, soundProblems, MAX_NOTES, MAX_SECONDS } from './instruments.js'

export const LIMITS = Object.freeze({
  silent: 0.005, // a peak under this is no sound at all
  clip: 0.98, // a peak over this distorts
  quiet: -40, // dB: under this an effect is lost beneath the music
  loud: -10, // dB: over this it jumps out
  flat: 0.5, // share of its length an effect may stay near its loudest; a struck sound falls away
  lines: 2, // a struck instrument shows at least this many pitches or bands in its first moment
  cents: 30 // how far the strongest pitch may sit from a note of the scale
})
export const db = (v) => 20 * Math.log10(Math.max(v, 1e-9))

// In-place FFT of 2^k points.
export function fft (re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len; const wr = Math.cos(ang); const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1; let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k; const b = a + len / 2
        const xr = re[b] * cr - im[b] * ci; const xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t
      }
    }
  }
}
// The strength of each frequency in a stretch of samples (a power of two long, padded with silence).
export function spectrum (samples, size, window = false) {
  const re = new Float64Array(size); const im = new Float64Array(size); const n = Math.min(samples.length, size)
  for (let i = 0; i < n; i++) re[i] = samples[i] * (window ? 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n) : 1)
  fft(re, im)
  const mag = new Float64Array(size / 2)
  for (let i = 0; i < size / 2; i++) mag[i] = Math.hypot(re[i], im[i])
  return mag
}

export function measure (samples, rate) {
  let peak = 0
  for (let i = 0; i < samples.length; i++) { const v = Math.abs(samples[i]); if (v > peak) peak = v }
  // loudness in windows of a hundredth of a second
  const size = Math.max(1, Math.round(rate / 100)); const levels = []
  for (let i = 0; i < samples.length; i += size) {
    let sum = 0; const end = Math.min(samples.length, i + size)
    for (let j = i; j < end; j++) sum += samples[j] * samples[j]
    levels.push(sum / size)
  }
  let most = 0 // the loudest tenth of a second
  for (let i = 0; i < levels.length; i++) { let sum = 0; for (let j = i; j < Math.min(levels.length, i + 10); j++) sum += levels[j]; if (sum / 10 > most) most = sum / 10 }
  // flat: of the time the sound can be heard at all (within 40 dB of its loudest window), the share spent within 6 dB of it
  const top = Math.max(0, ...levels); const heard = levels.filter(l => l > top / 1e4).length; const near = levels.filter(l => l > top / 4).length
  return { seconds: samples.length / rate, peak, loud: db(Math.sqrt(most)), flat: heard ? near / heard : 0 }
}

// The peaks of a spectrum that stand clear of each other: within `within` dB of the strongest, and
// with a dip of at least `dip` dB between any two.
function peaks (mag, within, dip) {
  const level = Array.from(mag, db); const top = Math.max(...level); const found = []
  const tops = []
  for (let i = 1; i < level.length - 1; i++) if (level[i] >= top - within && level[i] > level[i - 1] && level[i] >= level[i + 1]) tops.push(i)
  tops.sort((a, b) => level[b] - level[a])
  for (const i of tops) {
    const clear = found.every(j => { let low = Infinity; for (let k = Math.min(i, j); k <= Math.max(i, j); k++) low = Math.min(low, level[k]); return low <= level[i] - dip })
    if (clear) found.push(i)
  }
  return found
}
// How many separate pitches or bands sound in the first moment of a strike. A bare tone has one,
// however it fades. An instrument has its partials and its knock. The first 12 and the first 24
// thousandths of a second are both looked at: the short look catches partials that are gone at once,
// the longer one tells close partials apart.
export function lines (samples, rate) {
  let most = 0
  for (const ms of [12, 24]) {
    const n = Math.min(samples.length, Math.round(rate * ms / 1000))
    let size = 1; while (size < n * 8) size <<= 1
    most = Math.max(most, peaks(spectrum(samples.subarray(0, n), size, true), 30, 6).length)
  }
  return most
}
// The strongest pitch in a sound, in Hz.
export function pitch (samples, rate) {
  let size = 65536; while (size < samples.length) size <<= 1
  const mag = spectrum(samples, size); let at = 1
  for (let i = 1; i < mag.length - 1; i++) if (mag[i] > mag[at]) at = i
  const a = db(mag[at - 1]); const b = db(mag[at]); const c = db(mag[at + 1]); const bend = a - 2 * b + c
  return (at + (bend ? 0.5 * (a - c) / bend : 0)) * rate / size
}

// The flags a set of samples earns by its numbers alone.
export function flagsFor (m, limits = LIMITS) {
  const flags = []
  if (m.peak < limits.silent) return ['SILENT']
  if (m.peak > limits.clip) flags.push('CLIPS')
  if (m.loud < limits.quiet) flags.push('QUIET'); else if (m.loud > limits.loud) flags.push('LOUD')
  if (m.flat > limits.flat) flags.push('FLAT')
  return flags
}

// One row per sound in src/sounds.js. A code-made effect is rendered and measured; a recording is
// listed by its file (kit sound, run from a kit checkout, decodes and measures those).
//   SILENT CLIPS QUIET LOUD   by level          FLAT   a held tone, not a struck one
//   BARE   one pitch and nothing else           OFF-SCALE   a note that is not in the game's key
//   TUNE   a melody standing in for music       BROKEN   src/sounds.js cannot be read as sounds
export function reel ({ SOUNDS = {}, SCALE = null } = {}, { rate = 44100, limits = LIMITS } = {}) {
  const rows = []
  for (const [name, def] of Object.entries(SOUNDS)) {
    if (isFile(def)) { rows.push({ name, kind: 'file', file: def.file, flags: [] }); continue }
    const problems = soundProblems({ SOUNDS: { [name]: def }, SCALE })
    if (problems.length) { rows.push({ name, kind: 'code', flags: [problems.some(p => /tune written in code/.test(p)) ? 'TUNE' : 'BROKEN'], problems }); continue }
    const strikes = strikesOf(def, SCALE); const m = measure(renderEffect(def, SCALE, rate), rate)
    const flags = flagsFor(m, limits); let fewest = Infinity; let worst = 0
    const seen = new Set()
    for (const s of strikes) {
      const key = JSON.stringify([s.instrument, s.midi]); if (seen.has(key)) continue; seen.add(key)
      const one = renderStrike(s.instrument, s.hz, rate)
      fewest = Math.min(fewest, lines(one, rate))
      if (s.instrument.pitched !== false) { const off = centsOff(pitch(one, rate), SCALE); if (Math.abs(off) > Math.abs(worst)) worst = off }
    }
    if (!flags.includes('SILENT') && fewest < limits.lines) flags.push('BARE')
    if (Math.abs(worst) > limits.cents) flags.push('OFF-SCALE')
    rows.push({ name, kind: 'code', instruments: [...new Set(strikes.map(s => s.voice))], notes: strikes.length, ...m, lines: fewest, cents: Math.round(worst), flags })
  }
  return rows
}
export { MAX_NOTES, MAX_SECONDS }
