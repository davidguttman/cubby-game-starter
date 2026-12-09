// Check 3, the part read straight from the source: game code reads no devices, keeps no time of its
// own, touches no storage and draws no text; the rules draw nothing and play nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { ROOT, read, walk, code } from './stub.js'

const SRC = walk('src/').filter(path => /\.m?js$/.test(path))

const NOT_IN_GAME_CODE = [
  [/\b(addEventListener|removeEventListener|onkeydown|onkeyup|keydown|keyup|getGamepads|pointerdown|touchstart|mousedown)\b/, 'reads a device: buttons arrive through press and release'],
  [/\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/, 'touches storage: saves go through kit.commit'],
  [/\b(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\b|performance\s*\.\s*now|Date\s*\.\s*now|new\s+Date\b/, 'keeps its own time: use kit.clock and kit.scenes'],
  [/Math\s*\.\s*random/, 'rolls its own dice: use kit.random'],
  [/\b(fillText|strokeText|measureText)\b|\.font\s*=/, 'draws text: games have no words on screen'],
  [/\b(\w*AudioContext|MediaRecorder|createOscillator|createBufferSource|decodeAudioData)\b|new\s+Audio\b|createElement\s*\(\s*['"`]audio['"`]|<audio\b|\.play\s*\(\s*\)/, 'plays sound itself: ask for it by name with kit.sound'],
  [/\b(fetch|XMLHttpRequest|WebSocket|importScripts)\b/, 'uses the network'],
  [/\b(window|document|navigator|globalThis)\s*[.[]/, 'reaches for the page']
]
const NOT_IN_THE_RULES = [
  [/\b(getContext|fillRect|drawImage|strokeRect|clearRect|putImageData|fillStyle|globalAlpha)\b/, 'draws: the rules change state and the view draws it'],
  [/from\s+['"]\.\/(draw|sounds)\.js['"]/, 'imports the view or the sound table: the rules announce, others act']
]

test('there is game code to read', () => {
  for (const name of ['src/game.js', 'src/draw.js', 'src/content.js', 'src/sounds.js', 'src/passwords.js']) assert.ok(SRC.includes(name), name)
})

test('game code reads no devices, clocks, storage or network, and draws no text', () => {
  const found = []
  for (const path of SRC) for (const [pattern, why] of NOT_IN_GAME_CODE) { const m = pattern.exec(code(read(path))); if (m) found.push(`${path}: "${m[0]}" ${why}`) }
  assert.deepEqual(found, [])
})

test('the rules draw nothing and play nothing', () => {
  const found = []
  for (const [pattern, why] of NOT_IN_THE_RULES) { const m = pattern.exec(code(read('src/game.js'))); if (m) found.push(`src/game.js: "${m[0]}" ${why}`) }
  assert.deepEqual(found, [])
})

test('game code imports only its own files and the kit\'s', () => {
  const found = []
  for (const path of SRC) for (const m of code(read(path)).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const to = /^\.{1,2}\//.test(m[1]) ? new URL(m[1], new URL(path, 'file:///game/')).pathname : null
    if (!to || !(/^\/game\/(src|kit)\//.test(to) || to === '/game/art/atlas.js')) found.push(`${path}: ${m[1]}`) // art/atlas.js is the sheet's map, written by kit art cut
  }
  assert.deepEqual(found, [], 'no packages and no addresses: a game works offline from its own folder')
})

test('the pages name no device model and call nothing Cubby has retired', () => {
  const play = read('play.html'); const index = read('index.html')
  assert.ok(!/createControls|HandheldControls|controls\.js/.test(play), 'the on-screen pad is Cubby\'s; the old controls call is gone')
  assert.ok(!/<script[^>]+src=["']https?:|<link[^>]+href=["']https?:/.test(play + index), 'nothing is loaded from another site')
  assert.match(play, /kit\/core\/sdk\.js/)
})

// The handheld is the Cubby Buddy. Its hardware names are matched by hash so that they appear nowhere, not even here.
// kit/core/ and kit/shell/ are left out: those are Cubby's own files and the shared shell's, kept byte for byte.
const NAMES = new Set(['fe16337da99c0858a37ee4dc712bdef2ebb0ab9ff1ed51f7f87324fce95fe689', '98c8cd9be127112fe93a5adf92072140449476869069f5e031c5715d9d6a42d7', '1b04d1ce8e14d531685e49c1bd441c11765f39f4fb112751e374d2239c4c4f88'])
test('no file names the handheld\'s hardware', () => {
  const skip = /^(\.git|node_modules|releases|dist|\.kit|art|audio|kit\/core|kit\/shell)\//
  const files = walk('').filter(path => !skip.test(path) && /\.(m?js|cjs|html|md|toml|json|txt|css|ya?ml|py|sh)$/.test(path))
  const found = []
  for (const path of files) {
    const words = new Set(readFileSync(new URL(path, ROOT), 'utf8').toLowerCase().match(/[a-z0-9]+/g) || [])
    for (const word of words) if (NAMES.has(createHash('sha256').update(word).digest('hex'))) found.push(path)
  }
  assert.deepEqual(found, [], 'say "Cubby Buddy"')
})
