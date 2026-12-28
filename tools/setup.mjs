// Rewrites index.html, play.html and the game block of kit/manifest.json from game.toml.
// Run it after changing the id, title or canvas:   node tools/setup.mjs
// It never touches the other files under kit/: kit/tests/drift.test.js still fails if one of them changes.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseToml } from '../kit/toml.js'
import { SIZES, isSize, problem } from '../kit/canvas.js'

const ROOT = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8')
const game = parseToml(read('game.toml'))

if (typeof game.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(game.id)) {
  throw Error('game.toml: id must be a string of 1–80 lowercase letters, digits or dashes, not starting with a dash')
}
if (typeof game.title !== 'string' || !game.title.trim()) throw Error('game.toml: title is missing')
// Cubby games are 3:2 (the new Buddy's 720x480 screen): one of kit/canvas.js's SIZES. The old 4:3 sizes are refused.
if (!Array.isArray(game.canvas) || !isSize(game.canvas[0], game.canvas[1])) {
  throw Error(`game.toml: canvas must be ${SIZES.map(([w, h]) => `[${w}, ${h}]`).join(', ')}` + (Array.isArray(game.canvas) && game.canvas.length === 2 ? `. ${problem(game.canvas[0], game.canvas[1])}` : ''))
}

// A template copy can come with the demo's frozen releases. Never rewrite another game's history.
const releases = new URL('releases/', ROOT)
if (existsSync(releases)) {
  for (const entry of readdirSync(releases, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^\d+\.\d+\.\d+$/.test(entry.name)) throw Error('Unexpected release entry: ' + entry.name)
    const path = 'releases/' + entry.name + '/manifest.json'
    const { id } = JSON.parse(read(path))
    if (id === game.id || (Array.isArray(game.legacy_ids) && game.legacy_ids.includes(id))) continue
    const hint = id === 'lantern-path'
      ? 'For a new game, start from a copy without the Lantern Path sample releases. See README.md.'
      : 'Keep the original id in game.toml for an existing game. Never rewrite a release.'
    throw Error(`${path} belongs to "${id}", not "${game.id}". ${hint}`)
  }
}

const escapeHtml = (text) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
// How the Cubby Buddy shell's screen shows the canvas is the shell's own (kit/shell/, cubby-buddy-shell 0.2.0+):
// the new Buddy's 3:2 screen, a 3:2 game whole, a 4:3 game pillarboxed, never stretched. The pages set no fit.
const values = { id: game.id, title: escapeHtml(game.title), width: game.canvas[0], height: game.canvas[1] }
const manifest = JSON.parse(read('kit/manifest.json'))

for (const page of ['index.html', 'play.html']) {
  const text = read('tools/pages/' + page).replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw Error(`tools/pages/${page}: unknown value {{${key}}}`)
    return String(values[key])
  })
  writeFileSync(new URL(page, ROOT), text)
  manifest.files[page] = createHash('sha256').update(text).digest('hex')
}
manifest.game = { id: game.id, title: game.title, canvas: game.canvas }
writeFileSync(new URL('kit/manifest.json', ROOT), JSON.stringify(manifest, null, 2) + '\n')
console.log(`${game.id}: index.html and play.html written for "${game.title}" at ${game.canvas.join('x')}`)
