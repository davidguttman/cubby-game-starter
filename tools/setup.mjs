// Rewrites index.html, play.html and the game block of kit/manifest.json from game.toml.
// Run it after changing the id, title or canvas:   node tools/setup.mjs
// It never touches the other files under kit/: kit/tests/drift.test.js still fails if one of them changes.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseToml } from '../kit/toml.js'

const ROOT = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8')
const game = parseToml(read('game.toml'))

if (!/^[a-z0-9][a-z0-9-]*$/.test(game.id || '')) throw Error('game.toml: id must be lowercase letters, digits and dashes')
if (typeof game.title !== 'string' || !game.title.trim()) throw Error('game.toml: title is missing')
const sizes = [[640, 480], [320, 240], [160, 120]]
if (!Array.isArray(game.canvas) || !sizes.some(([w, h]) => game.canvas[0] === w && game.canvas[1] === h)) {
  throw Error('game.toml: canvas must be [640, 480], [320, 240] or [160, 120]')
}

const escapeHtml = (text) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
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
