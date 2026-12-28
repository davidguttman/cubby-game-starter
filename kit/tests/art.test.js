// Checks 17 and 18 on this game's pictures, with nothing but Node:
//   17  no sprite sliced flat along a side, none with the knockout colour left on it, each the height the size table says
//   18  every picture the view draws exists; the sheet matches the loose sprites it was packed from; every sprite and
//       every full-screen picture has a recipe; every recipe names its prompt and its image model
// A game with no pictures yet passes: there is nothing to be wrong. What a build needs before it can be shown
// (a title picture, the pause signs, a cover) is checked by `kit check --show`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { parts } from '../main.js'
import { artProblems, artFiles, createArt, loadImages, unpacked } from '../art.js'
import { ROOT, read, walk, code } from './stub.js'
import { readPng, crop } from './png.js'

const ART = parts.art; const SHEET = ART.SHEET || null; const PICTURES = ART.PICTURES || {}
const here = (path) => existsSync(new URL(path, ROOT))
const bytes = (path) => readFileSync(new URL(path, ROOT))
const sprites = SHEET ? SHEET.sprites : {}
const recipes = here('art/recipes/') ? Object.fromEntries(readdirSync(new URL('art/recipes/', ROOT)).filter(f => f.endsWith('.json')).map(f => [f.slice(0, -5), JSON.parse(read('art/recipes/' + f))])) : {}
const sheet = SHEET && here(SHEET.image) ? readPng(bytes(SHEET.image)) : null
const family = (name, table) => { if (name in table) return name; const p = name.split('-'); for (let n = p.length - 1; n > 0; n--) if (p.slice(0, n).join('-') in table) return p.slice(0, n).join('-'); return null }
const pixels = (name) => crop(sheet, sprites[name].at)

test('src/art.js names pictures that exist', () => {
  assert.deepEqual(artProblems(ART), [])
  assert.deepEqual(artFiles(ART).filter(file => !here(file)), [], 'named in src/art.js and not in the game')
  if (SHEET) { assert.ok(sheet, 'the sheet could not be read'); assert.deepEqual([sheet.width, sheet.height], SHEET.size, 'art/atlas.js is not about this art/atlas.png: run `kit art cut`') }
})

test('every picture the view draws by name exists', () => {
  const art = createArt(ART); const lost = []
  for (const path of walk('src/').filter(p => /\.m?js$/.test(p))) {
    for (const m of code(read(path)).matchAll(/\bart\s*\.\s*(draw|picture|size)\s*\(\s*(?:ctx\s*,\s*)?(['"])([^'"]+)\2/g)) if (!art.has(m[3])) lost.push(`${path}: art.${m[1]}('${m[3]}')`)
  }
  assert.deepEqual(lost, [], 'drawn by name and not on the sheet or in PICTURES')
})

test('the sheet is what the loose sprites pack to: nothing stale, nothing left over', () => {
  if (!SHEET) return
  for (const [name, s] of Object.entries(sprites)) {
    const [x, y, w, h] = s.at
    assert.ok(x >= 0 && y >= 0 && x + w <= sheet.width && y + h <= sheet.height, `${name} is off the sheet`)
    assert.ok(s.foot[0] >= 0 && s.foot[0] <= w && s.foot[1] === h, `${name} has no foot point`)
  }
  if (!here('art/web/')) return
  const loose = readdirSync(new URL('art/web/', ROOT)).filter(f => f.endsWith('.png') && !f.startsWith('_')).map(f => f.slice(0, -4))
  assert.deepEqual(loose.filter(n => !(n in sprites)), [], 'in art/web and not on the sheet: run `kit art cut`')
  assert.deepEqual(Object.keys(sprites).filter(n => !loose.includes(n)), [], 'on the sheet and no longer in art/web: run `kit art cut`')
  const stale = []
  for (const name of loose) {
    const file = bytes(`art/web/${name}.png`)
    if (createHash('sha256').update(file).digest('hex') !== sprites[name].sha256) { stale.push(name); continue }
    const one = readPng(file); const on = pixels(name)
    if (one.width !== on.width || one.height !== on.height || !one.data.equals(on.data)) stale.push(name)
  }
  assert.deepEqual(stale, [], 'changed since the sheet was packed: run `kit art cut`')
})

test('every sprite and every full-screen picture has a recipe, and its source picture is here', () => {
  const none = Object.entries(sprites).filter(([, s]) => !s.recipe || !(s.recipe in recipes)).map(([name]) => name)
  assert.deepEqual(none, [], 'on the sheet with no recipe in art/recipes: nobody could make it again')
  const outs = new Set(Object.values(recipes).map(r => r.out).filter(Boolean))
  assert.deepEqual(Object.values(PICTURES).filter(file => !outs.has(file)), [], 'a full-screen picture with no recipe whose "out" names it')
  if (here('art/src/')) for (const [name, r] of Object.entries(recipes)) if (r.sheet) assert.ok(here('art/src/' + r.sheet), `art/recipes/${name}.json cuts art/src/${r.sheet}, which is not here`)
})

test('every recipe names its prompt and the image model that made it', () => {
  for (const [name, r] of Object.entries(recipes)) {
    assert.ok(typeof r.prompt === 'string' && r.prompt.trim(), `art/recipes/${name}.json has no prompt: the recipe is how the picture is made again`)
    assert.ok(typeof r.model === 'string' && r.model.trim(), `art/recipes/${name}.json has no model: say which image model made it`)
  }
})

test('no sprite is sliced flat along a side', () => {
  if (!sheet) return
  const flat = new Set(Object.values(recipes).flatMap(r => r.flat || []))
  const bad = []
  for (const name of Object.keys(sprites)) {
    if (family(name, Object.fromEntries([...flat].map(n => [n, 1])))) continue
    const p = pixels(name); const on = (x, y) => p.data[(y * p.width + x) * 4 + 3] > 0
    // the outermost opaque column or row: a whole plant or animal is never a long straight line there
    const sides = { left: Array.from({ length: p.height }, (_, y) => on(0, y)), right: Array.from({ length: p.height }, (_, y) => on(p.width - 1, y)), top: Array.from({ length: p.width }, (_, x) => on(x, 0)) }
    for (const [side, line] of Object.entries(sides)) {
      const filled = line.filter(Boolean).length
      if (line.length >= 14 && filled / line.length > 0.5) bad.push(`${name} ${side} ${filled}/${line.length}`)
    }
  }
  assert.deepEqual(bad, [], 'cut through at the edge of its cell: give it more room on the sheet, or list it under "flat" in its recipe if it is meant to be flat-sided')
})

test('no sprite has the knockout colour left on it', () => {
  if (!sheet) return
  const bad = []
  for (const name of Object.keys(sprites)) {
    const p = pixels(name); let solid = 0; let fringe = 0
    for (let i = 0; i < p.width * p.height; i++) {
      if (p.data[i * 4 + 3] === 0) continue
      solid++
      const r = p.data[i * 4]; const g = p.data[i * 4 + 1]; const b = p.data[i * 4 + 2]
      const mint = Math.abs(r - 200) < 26 && Math.abs(g - 240) < 20 && Math.abs(b - 220) < 26
      const magenta = r > 220 && g < 60 && b > 220
      if (mint || magenta) fringe++
    }
    if (solid && fringe / solid > 0.03) bad.push(`${name} ${fringe}/${solid} pixels`)
  }
  assert.deepEqual(bad, [], 'the background colour of the sheet is still on the sprite')
})

test('every sprite is the height the size table gives it', () => {
  if (!sheet || !here('art/sizes.json')) return
  const sizes = JSON.parse(read('art/sizes.json')); const seen = new Set(); const bad = []
  for (const name of Object.keys(sprites).sort()) {
    const key = family(name, sizes)
    if (!key || typeof sizes[key] !== 'number' || seen.has(key)) continue
    seen.add(key) // the first of a family carries the height; its other poses share its scale
    const tall = sprites[name].at[3]; const slack = Math.max(2, Math.round(sizes[key] * 0.12))
    if (Math.abs(tall - sizes[key]) > slack) bad.push(`${name} is ${tall} tall, the table says ${sizes[key]}`)
  }
  assert.deepEqual(bad, [], 'art/sizes.json and the sheet disagree: run `kit art cut`')
  for (const key of Object.keys(sizes)) if (typeof sizes[key] === 'number') assert.ok(Object.keys(sprites).some(n => family(n, { [key]: 1 })), `art/sizes.json names "${key}", which is not on the sheet`)
})

// ---- pictures are unpacked before the game starts (0.12.7)

// A browser's Image, near enough: it arrives a moment after it is asked for.
const fakeImages = (more = {}) => {
  const asked = []
  function Image () { const img = this; img.width = 8; img.height = 6; Object.defineProperty(img, 'src', { set (file) { img.file = file; asked.push(img); Promise.resolve().then(() => img.onload()) } }); Object.assign(img, more) }
  return { Image, asked }
}

test('a host waits for every picture to be unpacked, and the game draws the unpacked one', async () => {
  const order = []
  const win = { ...fakeImages({ decode () { order.push('decode ' + this.file); return Promise.resolve() } }), createImageBitmap: (img) => { order.push('bitmap ' + img.file); return Promise.resolve({ bitmap: img.file, width: img.width, height: img.height }) } }
  const { images, ready } = loadImages(win, ['art/a.png', 'art/b.png'])
  assert.deepEqual(images, {}, 'nothing is in until it is unpacked')
  await ready
  assert.deepEqual(Object.keys(images).sort(), ['art/a.png', 'art/b.png'])
  assert.equal(images['art/a.png'].bitmap, 'art/a.png', 'the bitmap, which the browser keeps unpacked')
  assert.ok(order.indexOf('decode art/a.png') < order.indexOf('bitmap art/a.png'))
})

test('a browser that cannot unpack early, refuses, or never answers still starts the game with the picture as it arrived', async () => {
  const plain = fakeImages(); const a = loadImages(plain, ['art/a.png']); await a.ready
  assert.equal(a.images['art/a.png'], plain.asked[0], 'no decode, no bitmaps: the picture itself')
  const refuses = { ...fakeImages({ decode: () => Promise.reject(Error('no')) }), createImageBitmap: () => Promise.reject(Error('no')) }
  const b = loadImages(refuses, ['art/a.png']); await b.ready
  assert.equal(b.images['art/a.png'], refuses.asked[0])
  const wrong = { ...fakeImages(), createImageBitmap: () => Promise.resolve({ width: 1, height: 1 }) }
  const c = loadImages(wrong, ['art/a.png']); await c.ready
  assert.equal(c.images['art/a.png'], wrong.asked[0], 'a bitmap of the wrong size is not the picture')
  const img = { width: 8, height: 6 }
  assert.equal(await unpacked({ createImageBitmap: () => new Promise(() => {}) }, img, 20), img, 'never answered: the wait runs out')
})
