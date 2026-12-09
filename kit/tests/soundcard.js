// A stand-in sound card: enough of the browser's audio for kit/audio.js to run on, with every node,
// connection and call written down and nothing ever sounding. Like the real one it changes state a
// moment after it is asked to, so a test can catch the game and the card disagreeing.
import { existsSync } from 'node:fs'
import { assemble } from '../runtime.js'
import { createAudio } from '../audio.js'
import { memoryStore } from '../save.js'
import { ROOT } from './stub.js'

export function standInCard ({ state = 'suspended', rate = 44100 } = {}) {
  const record = { calls: [], nodes: [], sources: [], oscillators: 0, decoded: [], tap: null }
  const param = (value) => {
    const p = { value, events: [] }
    for (const kind of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime']) p[kind] = (v, t) => { p.events.push([kind, v, t]); p.value = v }
    p.cancelScheduledValues = () => {}
    return p
  }
  const node = (kind, more = {}) => { const n = { kind, to: [], ...more }; n.connect = (other) => { n.to.push(other); return other }; n.disconnect = () => { n.to.length = 0 }; record.nodes.push(n); return n }
  const turn = (to) => { record.calls.push(to === 'running' ? 'resume' : 'suspend'); return Promise.resolve().then(() => { card.state = to }) }
  const card = {
    record,
    state,
    sampleRate: rate,
    currentTime: 0,
    destination: node('speakers'),
    createGain: () => node('gain', { gain: param(1) }),
    createBuffer: (channels, length, sampleRate) => { const data = new Float32Array(length); return { length, sampleRate, duration: length / sampleRate, numberOfChannels: channels, getChannelData: () => data } },
    createBufferSource () {
      const s = node('source', { buffer: null, loop: false, onended: null, started: false, stopped: false, start () { s.started = true }, stop () { s.stopped = true } })
      record.sources.push(s); return s
    },
    createOscillator () { record.oscillators++; return node('oscillator', { frequency: param(440), start () {}, stop () {} }) },
    createMediaStreamDestination () { record.tap = node('recording', { stream: { getAudioTracks: () => ['the mix'] } }); return record.tap },
    decodeAudioData (bytes) { record.decoded.push(bytes.file); return Promise.resolve({ duration: 10, sampleRate: rate, length: rate * 10, file: bytes.file }) },
    resume: () => turn('running'),
    suspend: () => turn('suspended')
  }
  return card
}

// Lets everything the card and the loader have promised come true.
export const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)) }

// The files the game ships, as a loader: the bytes are a stand-in, but a file that is not in the game folder is not found.
export const shipped = (file) => Promise.resolve(existsSync(new URL(file, ROOT)) ? Object.assign(new ArrayBuffer(8), { file }) : null)
// A loader that finds every file, to test the wiring apart from what is on disk; and one that finds none.
export const everyFile = (file) => Promise.resolve(Object.assign(new ArrayBuffer(8), { file }))
export const noFile = () => Promise.resolve(null)

// The game on the real sound player, with the stand-in card under it.
export function wired (parts, { card = standInCard(), files = everyFile, ...opts } = {}) {
  const game = assemble(parts, { saves: memoryStore(), seed: 7, frames: null, audio: (tables) => createAudio({ ...tables, context: card, fetchTrack: files }), ...opts })
  return { game, card, audio: game.audio, record: card.record }
}

// The moment of leaving, written down: opens the pause menu, picks the leave sign, and returns what
// the sound card was asked to do from that press until well after the host heard about it.
export async function leaving (parts, opts = {}) {
  let atQuit = null
  const made = wired(parts, { ...opts, onQuit: () => { atQuit = { calls: made.record.calls.length, state: made.audio.state } } })
  const { game, card, record, audio } = made
  const tap = (button) => { game.press(button); if (audio.unlock) audio.unlock(); game.tick(40); game.release(button); game.tick(40) }
  game.start(); game.tick(40); tap('a'); await settle()
  tap('start'); tap('b') // pause and carry on, with no time for the card to settle: its last change is still on the way
  tap('start'); tap('right')
  const mark = record.calls.length
  tap('a') // leave
  const heard = atQuit
  await settle(); game.tick(3000); await settle()
  const out = { quit: !!heard, before: heard ? record.calls.slice(mark, heard.calls) : [], after: record.calls.slice(mark), state: audio.state, card: card.state }
  tap('a'); await settle()
  return { ...out, again: card.state, game }
}
