// Checks 19, 20 and 22, and the log that check 30 reads, on this game with no browser and no sound:
//   19  every name asked for is in src/sounds.js, every file it names is in the game, no tune is written in code
//   20  the reel: every code-made effect rendered to samples and measured
//   22  the real sound player on a stand-in sound card: the right track, quiet when it should be,
//       never woken on the way out, capture never at the speakers
// Nothing here can hear. These catch silence, clipping, beeps, wrong names and wrong timing; they do
// not say a sound is good. Measured, not heard.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { parts } from '../main.js'
import { STEP } from '../loop.js'
import { createAudio, unheard, soundSummary } from '../audio.js'
import { soundProblems, soundFiles, isFile } from '../instruments.js'
import { reel, LIMITS } from '../reel.js'
import { ROOT, read, walk, code, tap } from './stub.js'
import { standInCard, settle, wired, leaving, shipped, noFile } from './soundcard.js'
import { next } from '../../tests/player.js'

const SND = parts.sounds
const SOUNDS = SND.SOUNDS || {}; const TRACKS = SND.TRACKS || {}
const WORDS = Object.keys(parts.passwords.PASSWORDS)
const SRC = walk('src/').filter(path => /\.m?js$/.test(path))
const text = Object.fromEntries(SRC.map(path => [path, code(read(path))]))

// Plays with the scripted player to the end, letting the sound card catch up after every move.
async function playThrough (game, each = null, max = 6000) {
  for (let n = 0; n < max; n++) {
    await settle()
    const state = game.state
    if (each) each(state)
    if (state.ended) return
    const button = next(state)
    if (button) tap(game, button); else game.tick(STEP * 4)
  }
  throw Error(`The scripted player did not reach the end in ${max} moves`)
}

// ---- check 19: names, files, and no tune in code

test('every sound and track the game asks for by name is in src/sounds.js', () => {
  const lost = []
  for (const [path, source] of Object.entries(text)) {
    for (const m of source.matchAll(/\b(sound|track)\s*\(\s*(['"`])([^'"`]*)\2/g)) {
      const table = m[1] === 'sound' ? SOUNDS : TRACKS
      if (!Object.prototype.hasOwnProperty.call(table, m[3])) lost.push(`${path}: ${m[1]}('${m[3]}')`)
    }
  }
  assert.deepEqual(lost, [], 'asked for by name, and not in src/sounds.js: it would never sound')
})

test('every sound and track in src/sounds.js is used somewhere', () => {
  const others = Object.entries(text).filter(([path]) => path !== 'src/sounds.js').map(([, source]) => source).join('\n')
  const named = (name) => new RegExp(`(['"\`])${name.replace(/[^\w-]/g, '\\$&')}\\1`).test(others)
  const idle = [...Object.keys(SOUNDS).map(name => ['sound', name]), ...Object.keys(TRACKS).filter(name => name !== 'title').map(name => ['track', name])]
    .filter(([, name]) => !named(name)).map(([kind, name]) => `${kind} "${name}"`)
  assert.deepEqual(idle, [], 'in src/sounds.js, and nothing in src/ names it: play it or take it out')
})

test('every sound is an instrument on the scale or a file, and src/sounds.js can be played', () => {
  assert.deepEqual(soundProblems(SND).filter(p => !/tune written in code/.test(p)), [])
  if (Object.values(SOUNDS).some(def => !isFile(def))) assert.ok(SND.SCALE, 'a game with code-made effects names its SCALE')
})

test('no tune is written in code: music is a file, and a code-made sound is a few notes', () => {
  assert.deepEqual(soundProblems(SND).filter(p => /tune written in code/.test(p)), [])
  assert.deepEqual(reel(SND).filter(row => row.flags.includes('TUNE')).map(row => row.name), [])
  for (const [name, def] of Object.entries(TRACKS)) assert.ok(def === null || isFile(def), `track "${name}" is a file or null`)
})

test('every sound and music file is in the game folder', () => {
  const gone = soundFiles(SND).filter(file => !existsSync(new URL(file, ROOT)))
  assert.deepEqual(gone, [], 'named in src/sounds.js and not in the game: it would be silent')
})

test('with its music files missing the title is silent: nothing stands in for a tune', async () => {
  const { game, record, audio } = wired(parts, { files: noFile })
  game.start(); game.tick(STEP * 4); await settle(); game.tick(1000); await settle()
  assert.equal(game.state.screen, 'title')
  assert.equal(record.sources.filter(s => s.started).length, 0, 'something sounded on the title with no music file to play')
  assert.equal(record.oscillators, 0, 'a tone was made in code')
  assert.equal(audio.playing, null)
  assert.deepEqual(audio.missing.sort(), soundFiles(SND).sort(), 'every file that could not be had is listed')
})

// ---- check 22: the stand-in sound card

test('each screen plays its own track, the title\'s before any press, and no sound is made but from samples', async () => {
  for (const word of [null, ...WORDS]) {
    const { game, record, audio, card } = wired(parts)
    game.start(); game.tick(STEP * 2); await settle()
    assert.equal(audio.state, 'running'); assert.equal(card.state, 'running', 'the sound card is opened when the game starts')
    if (word) { game.jump(word); game.tick(STEP * 2) } // the frame after a jump is the one that asks for its track
    else if (TRACKS.title) assert.equal(audio.playing, 'title', 'the title track plays before any press')
    await playThrough(game, (state) => {
      const want = state.track !== null && TRACKS[state.track] ? state.track : null
      assert.equal(audio.playing, want, `on ${state.screen} from ${word || 'the title'}: the track sounding is not the one wanted`)
    })
    assert.equal(record.oscillators, 0, 'a tone was made in code')
    for (const source of record.sources) assert.ok(source.buffer, 'every sound is samples: an instrument rendered, or a file decoded')
    const tracks = record.sources.filter(s => s.loop)
    const voices = Math.max(1, ...Object.values(TRACKS).map(t => (t && Array.isArray(t.stems) ? t.stems.length : 1))) // a track with stems is that many sources
    assert.ok(tracks.filter(s => s.started && !s.stopped).length <= voices, 'one track at a time: the one before is faded out and stopped')
  }
})

test('the player says where the music is by the sound card\'s clock, inside the loop once it has gone round; nothing while none sounds', async () => {
  const { game, audio, card } = wired(parts)
  assert.equal(audio.position, null, 'nothing sounds before the game starts')
  game.start(); game.tick(STEP * 2); await settle()
  if (!TRACKS.title) { assert.equal(audio.position, null); return }
  const def = TRACKS.title; const began = card.currentTime
  assert.deepEqual(audio.position, { name: 'title', ms: 0 })
  card.currentTime = began + 0.5; assert.equal(Math.round(audio.position.ms), 500)
  if (def.loop !== false && def.loopEnd) {
    const from = def.loopStart || 0; const round = def.loopEnd - from
    card.currentTime = began + def.loopEnd + round + 0.25 // twice round and a quarter of a second
    assert.equal(Math.round(audio.position.ms), Math.round((from + 0.25) * 1000), 'the place is inside the loop, not past the end of the file')
  }
})

test('every sound the rules ask for reaches the sound log with its game time', async () => {
  const asked = []
  const game = {
    ...parts.game,
    createRules (kit) {
      const seen = new Proxy(kit, { get: (target, key) => (key === 'sound' ? (name) => { asked.push({ name, from: kit.clock.now, by: kit.clock.now + STEP * 5 }) /* a tick of several steps plays its sounds at its end */; return target.sound(name) } : Reflect.get(target, key)) })
      return parts.game.createRules(seen)
    }
  }
  const { game: g, audio } = wired({ ...parts, game })
  g.start(); g.tick(STEP)
  await playThrough(g)
  g.tick(STEP * 2)
  assert.deepEqual(unheard(audio.log, asked), [], 'asked for by the rules and missing from the log, or late')
  const counts = soundSummary(audio.log).sounds
  for (const name of Object.keys(counts)) assert.ok(name in SOUNDS)
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), asked.length, 'nothing sounded that the rules did not ask for')
})

test('an unknown sound or track name is an error', () => {
  const audio = createAudio({ context: standInCard(), sounds: SOUNDS, tracks: TRACKS, scale: SND.SCALE })
  audio.start()
  assert.throws(() => audio.play('no such sound'), /Unknown sound/)
  assert.throws(() => audio.track('no such track'), /Unknown track/)
  audio.track(null)
})

test('the sound card is suspended while paused and while stopped, and runs again after', async () => {
  const { game, card, audio } = wired(parts)
  game.start(); game.tick(STEP); tap(game, 'a'); await settle()
  assert.equal(card.state, 'running')
  tap(game, 'start'); await settle()
  assert.equal(game.state.paused, true); assert.equal(audio.state, 'suspended'); assert.equal(card.state, 'suspended', 'paused')
  tap(game, 'b'); await settle()
  assert.equal(card.state, 'running', 'carried on')
  game.stop(); await settle()
  assert.equal(card.state, 'suspended', 'stopped by the host')
  game.wake(); await settle()
  assert.equal(card.state, 'running', 'woken')
  tap(game, 'start'); game.stop(); game.wake(); await settle()
  assert.equal(card.state, 'suspended', 'woken with the pause menu still up')
  // faster than the card can follow: it must end where the game is, not where its last answer left it
  tap(game, 'b'); tap(game, 'start'); tap(game, 'b'); game.stop(); await settle()
  assert.equal(audio.state, 'suspended'); assert.equal(card.state, 'suspended', 'the card caught up with the game')
  game.wake(); game.stop(); game.wake(); await settle()
  assert.equal(card.state, 'running')
})

test('nothing wakes the sound card on the way out, and the next press brings it back', async () => {
  const out = await leaving(parts)
  assert.equal(out.quit, true, 'the host was told')
  assert.ok(!out.before.includes('resume'), 'the sound card was woken between choosing to leave and the host hearing of it')
  assert.ok(!out.after.includes('resume'), 'the sound card was woken after leaving, with nothing pressed')
  assert.equal(out.state, 'suspended'); assert.equal(out.card, 'suspended', 'sound is off on the title after leaving')
  assert.equal(out.again, 'running', 'the next press brings sound back')
})

test('a host that keeps the game on screen after leaving (onQuit answers false) has the title\'s music back with nothing pressed', async () => {
  const { game, card, audio } = wired(parts, { onQuit: () => false })
  game.start(); game.tick(STEP); tap(game, 'a'); await settle()
  tap(game, 'start'); tap(game, 'right'); tap(game, 'a'); await settle(); game.tick(STEP); await settle()
  assert.equal(game.state.quits, 1); assert.equal(game.state.screen, 'title')
  assert.equal(audio.state, 'running'); assert.equal(card.state, 'running', 'the title is what is looked at now: it sounds')
  if (TRACKS.title) assert.equal(audio.playing, 'title', 'and its music plays again')
})

test('no tune starts until every sound file is in, so nothing is still arriving behind a title cut to its score', async () => {
  const files = soundFiles({ SOUNDS, TRACKS }); if (!TRACKS.title || files.length < 2) return
  const held = []; const last = files.filter(file => file !== TRACKS.title.file).pop()
  const slow = (file) => (file === last ? new Promise(resolve => held.push(() => resolve(Object.assign(new ArrayBuffer(8), { file })))) : Promise.resolve(Object.assign(new ArrayBuffer(8), { file })))
  const { game, audio } = wired(parts, { files: slow })
  game.start(); game.tick(STEP); await settle(); game.tick(STEP); await settle()
  assert.equal(audio.loaded, false); assert.equal(audio.wanted, 'title'); assert.equal(audio.playing, null, 'the title\'s own file is in, and it still waits for the last one')
  assert.equal(audio.position, null, 'so a picture that follows the score has not begun')
  held.forEach(open => open()); await settle(); game.tick(STEP); await settle()
  assert.equal(audio.loaded, true); assert.equal(audio.playing, 'title', 'the last file arrived: the title plays')
})

test('a sound card that refuses to carry on after a pause is asked again until it does, and never while the game wants quiet', async () => {
  const card = standInCard(); const resume = card.resume; let refuse = false
  card.resume = () => (refuse ? (card.record.calls.push('resume'), Promise.reject(Error('busy'))) : resume())
  const { game, audio } = wired(parts, { card })
  game.start(); game.tick(STEP); tap(game, 'a'); await settle()
  tap(game, 'start'); await settle(); assert.equal(card.state, 'suspended')
  refuse = true; game.press('b'); game.tick(STEP); game.release('b'); await settle() // carried on with no unlock from a press: the host's menu closing is like this
  assert.equal(audio.state, 'running'); assert.equal(card.state, 'suspended', 'the card refused')
  const asked = () => card.record.calls.filter(c => c === 'resume').length; const before = asked()
  for (let i = 0; i < 40; i++) game.tick(STEP); await settle()
  assert.ok(asked() > before, 'it was asked again while the game ran')
  refuse = false
  for (let i = 0; i < 40; i++) game.tick(STEP); await settle()
  assert.equal(card.state, 'running', 'and carried on when it could'); const done = asked()
  for (let i = 0; i < 200; i++) game.tick(STEP); await settle()
  assert.equal(asked(), done, 'a card that runs is left alone')
  // WebKit's own word for a card stopped from outside
  tap(game, 'start'); await settle(); card.state = 'interrupted'; tap(game, 'b'); await settle()
  assert.equal(card.state, 'running', 'an interrupted card is asked to carry on too')
  // refused for good: the asking stops
  tap(game, 'start'); await settle(); refuse = true; game.press('b'); game.tick(STEP); game.release('b'); await settle(); const from = asked()
  for (let i = 0; i < 3000; i++) game.tick(STEP); await settle(); const most = asked()
  assert.ok(most - from <= 21, 'bounded: ' + (most - from))
  for (let i = 0; i < 600; i++) game.tick(STEP); await settle()
  assert.equal(asked(), most)
})

test('capture sends the whole mix to the recording and connects nothing to the speakers', async () => {
  const { game, card, record, audio } = wired(parts, { capture: true })
  game.start(); game.tick(STEP)
  await playThrough(game)
  assert.equal(audio.speakers, false); assert.ok(audio.volume > 0, 'the recording is at the real volume')
  assert.equal(audio.stream, record.tap.stream, 'the mix goes into the recording stream')
  assert.equal(record.nodes.filter(n => n.to.includes(card.destination)).length, 0, 'a node is connected to the speakers')
  assert.ok(record.sources.some(s => s.started), 'and sounds did play into it')
  const plain = wired(parts); plain.game.start()
  assert.equal(plain.audio.stream, null, 'no recording stream in normal play')
  assert.equal(plain.record.nodes.filter(n => n.to.includes(plain.card.destination)).length, 1, 'normal play reaches the speakers through the one mix')
})

test('silent runs everything at no volume', async () => {
  const run = async (silent) => { const made = wired(parts, { silent }); made.game.start(); made.game.tick(STEP); await playThrough(made.game); return made }
  const quiet = await run(true); const loud = await run(false)
  assert.equal(quiet.audio.volume, 0); assert.ok(loud.audio.volume > 0)
  const mix = (made) => made.record.nodes.filter(n => n.to.includes(made.card.destination))
  assert.equal(mix(quiet).length, 1); assert.equal(mix(quiet)[0].gain.value, 0, 'the one node at the speakers is at no volume')
  assert.equal(quiet.record.sources.filter(s => s.started).length, loud.record.sources.filter(s => s.started).length, 'the same sounds run either way')
  const ops = (made) => made.audio.log.map(e => [e.op, e.name, e.time])
  assert.deepEqual(ops(quiet), ops(loud), 'and the same log is kept')
})

test('the files the game ships are the ones the player loads', async () => {
  const { game, record, audio } = wired(parts, { files: shipped })
  game.start(); await audio.ready; await settle()
  const all = soundFiles(SND), effects = soundFiles({ SOUNDS: SND.SOUNDS, TRACKS: {} })
  assert.ok(record.decoded.every(file => all.includes(file)), 'nothing is decoded that the game does not ship')
  assert.ok(effects.every(file => record.decoded.includes(file)), 'every recorded effect is decoded at once')
  assert.deepEqual(audio.missing, [])
})

test('only the music playing is held decoded: a track given way is let go, and decoded again if it comes back', async () => {
  const card = standInCard({ state: 'running' })
  const tracks = { a: { file: 'audio/a.mp3', loop: true }, b: { file: 'audio/b.mp3', loop: true } }
  const audio = createAudio({ context: card, sounds: {}, tracks, fetchTrack: (file) => Promise.resolve(Object.assign(new ArrayBuffer(8), { file })) })
  audio.start(); await audio.ready; await settle()
  assert.deepEqual(audio.decoded, [], 'nothing is decoded before a track is wanted')
  audio.track('a'); await settle(); await settle()
  assert.equal(audio.playing, 'a'); assert.deepEqual(audio.decoded, ['audio/a.mp3'])
  audio.track('b'); await settle(); await settle()
  assert.equal(audio.playing, 'b'); assert.deepEqual(audio.decoded, ['audio/b.mp3'], 'a is let go once b sounds (its fading source keeps its own samples)')
  audio.track('a'); await settle(); await settle()
  assert.equal(audio.playing, 'a'); assert.deepEqual(card.record.decoded.filter(f => f === 'audio/a.mp3').length, 2, 'decoded again from the kept bytes')
})

test('a track with stems starts every stem at the same moment, and layers change only on a bar line', async () => {
  const card = standInCard({ state: 'running' })
  const tracks = { play: { file: 'audio/mix.mp3', stems: ['audio/drums.mp3', 'audio/bass.mp3', 'audio/tune.mp3'], loop: true, loopStart: 1, loopEnd: 9, bars: 4 } }
  const audio = createAudio({ context: card, sounds: {}, tracks, fetchTrack: (file) => Promise.resolve(Object.assign(new ArrayBuffer(8), { file })) })
  audio.start(); audio.track('play'); await audio.ready; await settle()
  const parts = card.record.sources.filter(s => s.started)
  assert.equal(parts.length, 3, 'the three stems play, not the whole file'); assert.ok(parts.every(s => s.loop && s.loopStart === 1 && s.loopEnd === 9))
  assert.deepEqual(audio.stems, [1, 1, 1], 'with no layers asked for, every stem sounds')
  card.currentTime = 2.5; audio.layers(1) // 1.5 s into the loop, half a bar (2 s) past its first bar line: the next is at 3
  assert.deepEqual(audio.stems, [1, 0, 0])
  const gains = card.record.nodes.filter(n => n.kind === 'gain' && n.to.some(t => t.kind === 'gain' && t !== n && t.to.length && t.to[0].kind === 'gain'))
  const stemGains = gains.slice(-3)
  for (const g of stemGains.slice(1)) {
    const [set, ramp] = g.gain.events.filter(e => e[2] >= 2.5).slice(-2)
    assert.deepEqual(set.slice(0, 1).concat(set[2]), ['setValueAtTime', 3], 'it waits for the bar line'); assert.deepEqual([ramp[0], ramp[1], ramp[2]], ['linearRampToValueAtTime', 0, 3.5], 'and fades out over a quarter of a bar')
  }
  assert.equal(stemGains[0].gain.events.filter(e => e[2] >= 2.5).length, 0, 'the drums are not touched')
  card.currentTime = 9.5; audio.layers(3) // past the end once: 0.5 s into the second time round, so the next bar line is at 1 + 2 = 3 s of the loop, 11 s on the clock
  assert.equal(stemGains[2].gain.events.at(-2)[2], 11)
  assert.throws(() => audio.layers(1.5), /whole number/)
  assert.ok(audio.log.some(e => e.op === 'layers' && e.n === 3 && e.bar === 11))
})

test('a track with stems falls back to its whole file when a stem cannot be had', async () => {
  const card = standInCard({ state: 'running' })
  const tracks = { play: { file: 'audio/mix.mp3', stems: ['audio/drums.mp3', 'audio/gone.mp3'], loop: true, loopStart: 1, loopEnd: 9, bars: 4 } }
  const audio = createAudio({ context: card, sounds: {}, tracks, fetchTrack: (file) => Promise.resolve(file.includes('gone') ? null : Object.assign(new ArrayBuffer(8), { file })) })
  audio.start(); audio.track('play'); await audio.ready; await settle()
  assert.equal(card.record.sources.filter(s => s.started).length, 1); assert.equal(audio.stems, null); assert.deepEqual(audio.missing, ['audio/gone.mp3'])
  audio.layers(1); assert.equal(audio.playing, 'play')
})

// ---- check 20: the reel

const rows = reel(SND)
const made = rows.filter(row => row.kind === 'code')
const flagged = (flag) => made.filter(row => row.flags.includes(flag)).map(row => `${row.name} (peak ${row.peak?.toFixed(3)}, ${row.loud?.toFixed(1)} dB)`)

test('the reel renders every code-made effect', () => {
  assert.equal(rows.length, Object.keys(SOUNDS).length)
  assert.deepEqual(made.filter(row => row.flags.includes('BROKEN')).map(row => `${row.name}: ${row.problems.join('; ')}`), [])
})

test('no effect is silent', () => {
  assert.deepEqual(flagged('SILENT'), [], `a peak under ${LIMITS.silent} is no sound at all`)
})

test('no effect clips', () => {
  assert.deepEqual(flagged('CLIPS'), [], `a peak over ${LIMITS.clip} distorts: lower its gain`)
})

test('every effect is loud enough to hear and not loud enough to jump out', () => {
  assert.deepEqual([...flagged('QUIET'), ...flagged('LOUD')], [], `the loudest tenth of a second must sit between ${LIMITS.quiet} and ${LIMITS.loud} dB`)
})

test('every effect is a struck instrument, not a bare tone or a flat beep', () => {
  assert.deepEqual(made.filter(row => row.flags.includes('BARE')).map(row => `${row.name} (${row.lines} pitch)`), [], 'one pitch and nothing else is a beep: an instrument has partials and a knock')
  assert.deepEqual(made.filter(row => row.flags.includes('FLAT')).map(row => `${row.name} (${Math.round(row.flat * 100)}% of its length at full level)`), [], 'a struck sound falls away')
})

test('every effect with a pitch is on the game\'s scale', () => {
  assert.deepEqual(made.filter(row => row.flags.includes('OFF-SCALE')).map(row => `${row.name} (${row.cents} cents off)`), [], 'an effect off the key of the music clashes with it')
})
