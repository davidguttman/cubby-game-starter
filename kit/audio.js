// Sound. The rest of the kit talks to one small interface, and there are two things behind it:
// createAudio (the real player, on a sound card a host hands in) and createNullAudio (no sound at
// all, for tests of rules).   start()  stop()  suspend()  resume()  play(name, time)  track(name, time)  state  log
//   start    the game has begun; from here sound may run
//   suspend  go quiet and hold everything where it is (pause, sleep, a hidden tab)
//   resume   carry on after a suspend
//   stop     drop every sound and the music; nothing is left to carry on
// state is 'off', 'running' or 'suspended': what the game wants, at once, whatever the sound card is
// still doing. A name that is not in src/sounds.js is an error. log holds everything asked for, with
// its game time, so a tool can compare what should have sounded with what did.
//
// The real player never makes a sound card itself: only browser.js and cubby.js do, and pass it in.
//   silent    everything runs, same nodes, same log, with the volume at nothing
//   capture   the whole mix goes to a recording (audio.stream) and nothing reaches the speakers
//   trailer   the music runs at no volume: a trailer has one music bed, laid under the effects afterwards
// Effects are instruments rendered to samples (instruments.js); recordings and music are files,
// decoded to samples too, so every sound passes through the one mix that capture records.
// Music is always a file. With its file missing a track is silent: nothing ever stands in for a tune.
// A track may also name its stems: { file, stems: [file, ...], bar, ... }, the same loop split into
// parts (drums, bass, melody), every file cut at the same points. Then the stems play together from
// the same moment, and layers(n) sounds the first n of them; a change waits for the next bar line of
// the loop and fades in over a quarter of a bar, so the parts never drift and never come in mid-bar.
// The whole file is still the track's plain form: kit sound, the trailer bed, and the fallback when a
// stem cannot be had.
import { renderEffect, soundProblems, soundFiles, isFile } from './instruments.js'

export const MASTER = 0.9 // the volume of the whole mix
export const MUSIC = 0.6 // music sits under the effects
const TENDS = 20 // how many more times a card that will not carry on is asked (the game asks about twice a second)
export const FADE = 0.6 // seconds for one track to give way to the next
const has = (table, name) => Object.prototype.hasOwnProperty.call(table, name)
const unknown = (kind, name) => Error(`Unknown ${kind} "${name}": add it to src/sounds.js`)

export function createNullAudio ({ sounds = {}, tracks = {}, silent = false, capture = false } = {}) {
  const log = []; let state = 'off'; let now = null; let layers = null
  const note = (op, more) => { log.push({ op, ...more }) }
  return {
    silent,
    capture,
    log,
    get state () { return state },
    get playing () { return now },
    get layers () { return layers },
    start () { if (state === 'off') { state = 'running'; note('start') } },
    suspend () { if (state === 'running') { state = 'suspended'; note('suspend') } },
    resume () { if (state === 'suspended') { state = 'running'; note('resume') } },
    stop () { now = null; note('stop') },
    play (name, time = 0) {
      if (!has(sounds, name)) throw unknown('sound', name)
      note('play', { name, time })
    },
    track (name, time = 0) {
      if (name !== null && !has(tracks, name)) throw unknown('track', name)
      now = name; note('track', { name, time })
    },
    layers (n, time = 0) { layers = n; note('layers', { n, time }) }
  }
}

// context: an AudioContext, or anything shaped like one (a stand-in in tests, an offline one in tools).
// fetchTrack(file): the bytes of a sound or music file as a promise, or null if it cannot be had.
export function createAudio ({ context, sounds = {}, tracks = {}, scale = null, silent = false, capture = false, trailer = false, fetchTrack = null, keep = 2000 } = {}) {
  if (!context) throw Error('createAudio needs a sound card: pass context')
  const problems = soundProblems({ SOUNDS: sounds, TRACKS: tracks, SCALE: scale })
  if (problems.length) throw Error('src/sounds.js: ' + problems.join('; '))
  const ctx = context; const log = []
  const note = (op, more) => { log.push({ op, ...more }); if (log.length > keep) log.shift() }

  // One mix: effects and music meet at master, and master goes to the speakers or to the recording, never both.
  const master = ctx.createGain(); master.gain.value = silent ? 0 : MASTER
  const music = ctx.createGain(); music.gain.value = trailer ? 0 : MUSIC; music.connect(master)
  const effects = ctx.createGain(); effects.connect(master)
  const tap = capture ? ctx.createMediaStreamDestination() : null
  master.connect(tap || ctx.destination)

  let state = 'off'; let want = null; let now = null // now: { name, source, gain, stems, at, def }, the track sounding
  let loaded = false // every file has arrived (or been given up on) and every effect is decoded
  let owed = 0 // looks still owed to a card that was asked to carry on and has not (tend)
  let layers = null // how many stems sound (null: all of them)
  const live = new Set() // effects still sounding
  const made = {} // effect name -> its samples as a buffer
  const files = {} // file -> its buffer; null if it could not be had; not there while it is on its way (or let go)
  const bytesOf = {} // file -> its compressed bytes, kept so a track let go can be decoded again; null if it could not be had
  const decoding = new Set()
  const missing = []

  for (const [name, def] of Object.entries(sounds)) {
    if (isFile(def)) continue
    const samples = renderEffect(def, scale, ctx.sampleRate)
    made[name] = ctx.createBuffer(1, samples.length, ctx.sampleRate)
    made[name].getChannelData(0).set(samples)
  }
  // Every file is fetched at once, so the title's music is ready as early as it can be. Effects are decoded at once
  // (they are short and any may sound at any moment); music is decoded only while it is wanted. Decoded sound is raw
  // samples, ~0.38 MB a second: a game that decoded every tune and kept it ran the RG34XXSP (1 GB, no swap) out of
  // memory and froze it for seconds. A track given way is let go (its fading source keeps its own samples) and decoded
  // again from its kept bytes if it comes back.
  const effectFiles = new Set(Object.values(sounds).filter(isFile).map(def => def.file))
  const trackFiles = new Set(soundFiles({ SOUNDS: {}, TRACKS: tracks }).filter(file => !effectFiles.has(file)))
  const copy = (b) => { const c = b.slice ? b.slice(0) : b; if (b.file) c.file = b.file; return c } // decoding takes the bytes away
  function decode (file) {
    if (has(files, file) || decoding.has(file)) return
    const bytes = bytesOf[file]
    if (!bytes) { files[file] = null; if (!missing.includes(file)) missing.push(file); return }
    decoding.add(file)
    Promise.resolve().then(() => ctx.decodeAudioData(copy(bytes))).then(buffer => buffer, () => null).then(buffer => {
      decoding.delete(file); files[file] = buffer || null; if (!buffer && !missing.includes(file)) missing.push(file); pump()
    })
  }
  const fetched = (file, bytes) => { bytesOf[file] = bytes || null; if (!bytes && !missing.includes(file)) missing.push(file); if (effectFiles.has(file)) { decode(file); return new Promise(resolve => { const wait = () => (has(files, file) ? resolve() : setTimeout(wait, 0)); wait() }) } }
  const ready = Promise.all(soundFiles({ SOUNDS: sounds, TRACKS: tracks }).map(file =>
    Promise.resolve().then(() => (fetchTrack ? fetchTrack(file) : null)).then(bytes => fetched(file, bytes), () => fetched(file, null)))).then(() => { loaded = true; pump() })
  const filesOf = (def) => (def ? [def.file, ...(def.stems || [])] : [])
  function letGo (def) { const keepNow = new Set(filesOf(def)); for (const file of trackFiles) if (!keepNow.has(file) && files[file]) delete files[file] }

  // Makes the sound card agree with what the game wants. A pause can overtake a change the card has
  // not finished, so this looks once more when the card settles. It only ever moves towards `state`:
  // after leaving, state is 'suspended', and nothing here can wake the card.
  function settle (again = true) {
    const on = state === 'running'; let turning = null
    try {
      if (on && ctx.state !== 'running' && ctx.state !== 'closed') turning = ctx.resume() // 'suspended', or WebKit's 'interrupted', which nothing else here would ever leave
      else if (!on && ctx.state === 'running') turning = ctx.suspend()
    } catch (_) {}
    if (turning && turning.then) turning.then(() => { if (again) settle(false) }, () => {})
  }

  function fadeOut (old) {
    const at = ctx.currentTime; const g = old.gain.gain
    g.cancelScheduledValues(at); g.setValueAtTime(g.value, at); g.linearRampToValueAtTime(0, at + FADE)
    for (const source of old.sources) { try { source.stop(at + FADE + 0.05) } catch (_) {} }
  }
  // The next bar line of a stems track after the moment `at`, in the sound card's time. Bars are counted
  // from loopStart (a loop is cut on a downbeat) and the loop's end is a bar line too.
  function nextBar (track, at) {
    const def = track.def; const from = def.loopStart || 0; const to = def.loopEnd || track.length
    const bar = def.bars ? (to - from) / def.bars : def.bar
    let p = at - track.at
    if (p >= to) p = from + ((p - from) % (to - from))
    const q = p - from
    if (q < 0) return at - q
    let k = Math.ceil((q + 0.01) / bar) * bar
    if (k > to - from - 0.01) k = to - from
    return at + (k - q)
  }
  // Sets each stem's gain to on or off: now (a track starting), or from the next bar line.
  function mix (track, atOnce) {
    const n = layers === null ? track.stems.length : layers
    const at = ctx.currentTime; const bar = atOnce ? at : nextBar(track, at)
    const def = track.def; const fade = atOnce ? 0 : (def.bars ? ((def.loopEnd || 0) - (def.loopStart || 0)) / def.bars : def.bar) / 4
    track.stems.forEach((stem, i) => {
      const to = i < n ? 1 : 0; const g = stem.gain.gain
      if (atOnce) { g.setValueAtTime(to, at); stem.on = to; return }
      if (stem.on === to) return
      g.cancelScheduledValues(at); g.setValueAtTime(g.value, at); g.setValueAtTime(g.value, bar); g.linearRampToValueAtTime(to, bar + fade)
      stem.on = to
    })
    if (!atOnce) note('layers', { n, at, bar })
  }
  // Brings the music round to the track wanted. The next track waits until it is decoded, so a
  // change never opens a gap; then the two cross over. A track with no file yet is silence.
  function pump () {
    if (state === 'off') return
    const def = want === null ? null : tracks[want]
    const name = def ? want : null
    if ((now ? now.name : null) === name) return
    if (name) { if (!(def.file in bytesOf) && trackFiles.has(def.file)) return; for (const file of filesOf(def)) if (file in bytesOf) decode(file) } // its bytes are still on their way
    // The first tune waits for every other file to be in (its own decoding goes on meanwhile). A title whose picture
    // is cut to its score starts when the score does, and by then nothing is still arriving behind it to make it stutter.
    if (name && !loaded) return
    if (name && !has(files, def.file)) return
    if (name && def.stems && def.stems.some(file => !has(files, file))) return // every part of it, or none
    const buffer = name ? files[def.file] : null
    const parts = name && def.stems && def.stems.every(file => files[file]) ? def.stems.map(file => files[file]) : null
    const at = ctx.currentTime; const first = !now
    if (now) { fadeOut(now); now = null }
    letGo(def) // every other tune: the one fading out keeps its own samples
    if (!buffer && !parts) return
    const gain = ctx.createGain()
    const play = (buf, to) => {
      const source = ctx.createBufferSource()
      source.buffer = buf; source.loop = def.loop !== false
      if (source.loop && def.loopEnd) { source.loopStart = def.loopStart || 0; source.loopEnd = def.loopEnd }
      source.connect(to); return source
    }
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(def.gain ?? 1, at + (first ? 0.05 : FADE))
    gain.connect(music)
    const stems = parts ? parts.map(buf => { const g = ctx.createGain(); g.connect(gain); return { gain: g, source: play(buf, g), on: null } }) : null
    const sources = stems ? stems.map(stem => stem.source) : [play(buffer, gain)]
    const mine = { name, source: sources[0], sources, gain, stems, at, def, length: (parts || [buffer])[0].duration }; now = mine
    if (stems) mix(mine, true)
    for (const source of sources) source.start(at, 0) // every stem from the same moment
    sources[0].onended = () => { if (now === mine) now = null } // a track that plays once is over
    note('music', { name, at, ...(stems ? { stems: stems.length } : {}) })
  }

  return {
    silent,
    capture,
    log,
    context: ctx,
    ready, // settles when every file has been fetched (or given up on) and every effect decoded; music decodes when wanted
    get state () { return state },
    get wanted () { return want },
    get playing () { return now ? now.name : null }, // the track really sounding
    get loaded () { return loaded }, // every file is in; until then no tune starts
    // Where that track is, by the sound card's own clock: { name, ms } with ms its place in the file (inside the loop once it
    // has gone round). null while nothing sounds. A picture cut to a tune reads this, since the game's clock and the card's drift.
    get position () {
      if (!now || state !== 'running') return null
      const def = now.def; let s = Math.max(0, ctx.currentTime - now.at)
      if (def.loop !== false) { const from = def.loopEnd ? (def.loopStart || 0) : 0; const to = def.loopEnd || now.length; if (to > from && s >= to) s = from + (s - from) % (to - from) }
      return { name: now.name, ms: s * 1000 }
    },
    get layers () { return layers }, // how many stems are wanted (null: all)
    get stems () { return now && now.stems ? now.stems.map(stem => stem.on) : null }, // each stem of the track sounding: 1 on, 0 off (the bar it waits for counts as done)
    get volume () { return master.gain.value },
    get speakers () { return !tap },
    get stream () { return tap ? tap.stream : null }, // with capture: the whole mix, for a recorder
    get missing () { return [...missing] }, // files that could not be had
    get decoded () { return Object.keys(files).filter(file => files[file]) }, // the files held as samples right now
    start () { if (state !== 'off') return; state = 'running'; note('start', { at: ctx.currentTime }); settle(); pump() },
    suspend () { if (state !== 'running') return; state = 'suspended'; note('suspend', { at: ctx.currentTime }); settle() },
    resume () { if (state !== 'suspended') return; state = 'running'; note('resume', { at: ctx.currentTime }); owed = TENDS; settle() },
    // The game calls this now and then while it runs. A card asked to carry on after a pause or the host's menu may refuse
    // once (its output was busy) and say nothing more; settle looks twice and then nobody asked again, so the game played on
    // in silence. This asks again, a bounded number of times after each carry-on, and never when the game wants quiet.
    tend () {
      if (state !== 'running' || !owed) return
      if (ctx.state === 'running') { owed = 0; return }
      owed--; note('tend', { card: ctx.state, at: ctx.currentTime }); settle(false)
    },
    // A host calls this on every press. A browser holds the sound card shut until the player has
    // pressed something; this opens it then, and only while the game wants sound.
    unlock () { if (state === 'running') settle() },
    stop () {
      for (const source of live) { try { source.stop() } catch (_) {} }
      live.clear()
      if (now) { for (const source of now.sources) { try { source.stop() } catch (_) {} } now = null }
      want = null; note('stop', { at: ctx.currentTime })
    },
    play (name, time = 0) {
      if (!has(sounds, name)) throw unknown('sound', name)
      const def = sounds[name]; const buffer = isFile(def) ? files[def.file] : made[name]
      note('play', { name, time, at: ctx.currentTime, ...(buffer ? {} : { lost: true }) }) // lost: its file is not here (yet)
      if (!buffer || state !== 'running') return
      const source = ctx.createBufferSource(); source.buffer = buffer
      if (isFile(def) && def.gain !== undefined) { const gain = ctx.createGain(); gain.gain.value = def.gain; source.connect(gain); gain.connect(effects) } else source.connect(effects)
      live.add(source); source.onended = () => live.delete(source)
      source.start(ctx.currentTime)
    },
    track (name, time = 0) {
      if (name !== null && !has(tracks, name)) throw unknown('track', name)
      want = name; note('track', { name, time, at: ctx.currentTime }); pump()
    },
    // How many of a stems track's parts sound, from the next bar line. A track with no stems ignores it.
    layers (n, time = 0) {
      if (!(Number.isInteger(n) && n >= 0)) throw Error(`layers takes a whole number, not ${n}`)
      if (n === layers) return
      layers = n; note('layers', { n, time, at: ctx.currentTime })
      if (now && now.stems) mix(now, false)
    }
  }
}

// What a sound log holds, in short: how often each sound was asked for and the tracks in order.
export function soundSummary (log) {
  const sounds = {}; const tracks = []; let lost = 0
  for (const e of log) {
    if (e.op === 'play') { sounds[e.name] = (sounds[e.name] || 0) + 1; if (e.lost) lost++ }
    if (e.op === 'track' && tracks[tracks.length - 1] !== e.name) tracks.push(e.name)
  }
  return { sounds, tracks, music: log.filter(e => e.op === 'music').map(e => e.name), lost }
}

// Compares a sound log with what should have sounded. expected is a list of { name, by } for effects
// and { track, by } for music, where `by` is the game time in ms it must have been asked for by
// (leave it out for "at any time"), and `from` the earliest time that counts. Each log entry answers
// one expectation. Returns what is missing or late; an empty list means everything was there.
export function unheard (log, expected) {
  const used = new Set(); const out = []
  for (const want of [...expected].sort((a, b) => (a.by ?? Infinity) - (b.by ?? Infinity))) {
    const op = want.track !== undefined ? 'track' : 'play'; const name = want.track !== undefined ? want.track : want.name
    const at = log.findIndex((e, i) => !used.has(i) && e.op === op && e.name === name && e.time >= (want.from ?? -Infinity) && !e.lost)
    if (at < 0) { out.push({ ...want, why: 'missing' }); continue }
    used.add(at)
    if (want.by !== undefined && log[at].time > want.by + 1e-6) out.push({ ...want, why: 'late', time: log[at].time })
  }
  return out
}
