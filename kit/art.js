// The game's pictures. There are two kinds, both named in src/art.js:
//   SHEET      the one sheet of small pictures, cut and packed by `kit art cut` (art/atlas.js)
//   PICTURES   full-screen pictures, each its own file: { title: 'art/title.png' }
// The view draws them by name through frame.art:
//   art.draw(ctx, 'bear-0', x, y)                  a sprite standing with its foot point at x, y
//   art.draw(ctx, 'bear-0', x, y, { flip: true })  facing the other way
//   art.draw(ctx, 'heart', x, y, { from: 'corner' | 'middle' })   placed by its corner or its middle
//   art.picture(ctx, 'title')                      a full-screen picture at 0, 0 (or at x, y)
//   art.has(name)   art.size(name)                 is there such a picture; its [width, height]
// A name that is not there is an error, never a blank: a missing picture must fail a test.
// The pictures themselves are handed in by the host as images[file]. With none (tests of rules and
// of drawing order) a stand-in with the right name and size is drawn, so the calls can be counted.
const has = (table, name) => Object.prototype.hasOwnProperty.call(table, name)

export function artFiles ({ SHEET = null, PICTURES = {} } = {}) {
  return [...new Set([...(SHEET ? [SHEET.image] : []), ...Object.values(PICTURES)])]
}

export function artProblems ({ SHEET = null, PICTURES = {} } = {}) {
  const out = []
  if (SHEET !== null) {
    if (!SHEET || typeof SHEET.image !== 'string' || !SHEET.sprites || typeof SHEET.sprites !== 'object') out.push('SHEET must be the one from art/atlas.js, or null')
    else for (const [name, s] of Object.entries(SHEET.sprites)) if (!s || !Array.isArray(s.at) || s.at.length !== 4 || !Array.isArray(s.foot)) out.push(`sprite "${name}" has no place on the sheet`)
  }
  if (!PICTURES || typeof PICTURES !== 'object') out.push('PICTURES must be { name: file }')
  else for (const [name, file] of Object.entries(PICTURES)) {
    if (typeof file !== 'string' || !/^art\/[A-Za-z0-9_./-]+\.(png|jpg|webp)$/.test(file)) out.push(`picture "${name}" must name a file under art/`)
    if (SHEET && SHEET.sprites && has(SHEET.sprites, name)) out.push(`"${name}" is both a sprite on the sheet and a picture`)
  }
  return out
}

export function createArt ({ SHEET = null, PICTURES = {} } = {}, images = null) {
  const problems = artProblems({ SHEET, PICTURES })
  if (problems.length) throw Error('src/art.js: ' + problems.join('; '))
  const sprites = SHEET ? SHEET.sprites : {}
  const standIn = (file, width, height) => ({ name: file, width, height })
  const image = (file, width, height) => (images && images[file]) || standIn(file, width, height)
  const unknown = (name) => Error(`Unknown picture "${name}": cut it into the sheet with \`kit art cut\`, or add it to PICTURES in src/art.js`)
  return {
    names: Object.freeze([...Object.keys(sprites), ...Object.keys(PICTURES)]),
    has: (name) => has(sprites, name) || has(PICTURES, name),
    size (name) {
      if (has(sprites, name)) return [sprites[name].at[2], sprites[name].at[3]]
      if (has(PICTURES, name)) { const img = images && images[PICTURES[name]]; return img ? [img.width, img.height] : null }
      throw unknown(name)
    },
    draw (ctx, name, x, y, { flip = false, from = 'foot' } = {}) {
      if (!has(sprites, name)) throw unknown(name)
      const [sx, sy, w, h] = sprites[name].at; const [fx, fy] = sprites[name].foot
      const ox = from === 'corner' ? 0 : from === 'middle' ? Math.round(w / 2) : (flip ? w - fx : fx)
      const oy = from === 'corner' ? 0 : from === 'middle' ? Math.round(h / 2) : fy
      const sheet = image(SHEET.image, SHEET.size[0], SHEET.size[1])
      const dx = Math.round(x) - ox; const dy = Math.round(y) - oy
      if (!flip) { ctx.drawImage(sheet, sx, sy, w, h, dx, dy, w, h); return }
      ctx.save(); ctx.translate(dx + w, dy); ctx.scale(-1, 1); ctx.drawImage(sheet, sx, sy, w, h, 0, 0, w, h); ctx.restore()
    },
    picture (ctx, name, x = 0, y = 0) {
      if (!has(PICTURES, name)) throw unknown(name)
      ctx.drawImage(image(PICTURES[name], 0, 0), Math.round(x), Math.round(y))
    }
  }
}

// For a host: starts loading every picture file and says when they are all in. images fills as they
// arrive; ready is a promise, or null when the game has no pictures (then nothing waits).
// "In" means unpacked, not only arrived. A browser keeps an arrived picture packed until it is first drawn, and unpacks
// it right then, in the middle of a frame; short of memory it may also throw the unpacked picture away and do it again.
// A film that shows a new picture every second or two froze at each one on a 1 GB handheld. So each picture is unpacked
// here, before the first frame, and held as a bitmap the browser keeps; where it cannot be, the picture itself is used.
const UNPACK_WAIT = 4000 // ms; a browser that never answers must not keep the game from starting
export function unpacked (win, img, limit = UNPACK_WAIT) {
  if (typeof img.decode !== 'function' && typeof win.createImageBitmap !== 'function') return Promise.resolve(img) // nothing here can unpack it early
  const asked = Promise.resolve()
    .then(() => (typeof img.decode === 'function' ? img.decode() : null)).catch(() => null)
    .then(() => (typeof win.createImageBitmap === 'function' ? win.createImageBitmap(img) : img))
    .then(bitmap => (bitmap && bitmap.width === img.width && bitmap.height === img.height ? bitmap : img), () => img)
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(img), limit)
    asked.then(picture => { clearTimeout(timer); resolve(picture) })
  })
}
export function loadImages (win, files) {
  if (!files || !files.length) return { images: null, ready: null }
  const images = {}
  const ready = Promise.all(files.map(file => new Promise((resolve, reject) => {
    const img = new win.Image()
    img.onload = () => unpacked(win, img).then(picture => { images[file] = picture; resolve() })
    img.onerror = () => reject(Error('Could not load the picture ' + file))
    img.src = file
  })))
  return { images, ready }
}
