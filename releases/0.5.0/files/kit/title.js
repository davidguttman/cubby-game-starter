// The version on the title: small, bottom right of the safe middle (kit/canvas.js, so the old Buddy's crop keeps it),
// and readable on any picture, because every light pixel sits inside a dark outline. Drawn with rectangles; there is
// no text drawing in a game. A game that is not a store game (a one-off, a present) may leave it off its title by
// exporting TITLE_VERSION = false from src/game.js; the version is still in VERSION, the code and every release.
import { safe } from './canvas.js'
export const LIGHT = '#fff4d6'
export const DARK = '#1a2412'
const GLYPHS = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111',
  '.': '000000000000010'
}
export const VERSION_FORM = /^\d+\.\d+\.\d+$/

// Where the version goes, in canvas pixels: { unit, x, y, w, h, cells } with one [x, y] per lit cell.
export function versionLayout (version, W, H) {
  if (!VERSION_FORM.test(version)) throw Error(`A version looks like 1.2.3, not "${version}"`)
  const unit = Math.max(1, Math.round(H / 120))
  const middle = safe(W, H)
  const w = (version.length * 4 - 1) * unit; const h = 5 * unit
  const x = middle.x + middle.w - w - 4 * unit; const y = H - h - 4 * unit
  const cells = []
  ;[...version].forEach((ch, n) => {
    const bits = GLYPHS[ch]
    for (let i = 0; i < 15; i++) if (bits[i] === '1') cells.push([x + (n * 4 + i % 3) * unit, y + Math.floor(i / 3) * unit])
  })
  return { unit, x, y, w, h, cells }
}

export function drawVersion (ctx, version, W, H) {
  const { unit, cells } = versionLayout(version, W, H)
  ctx.fillStyle = DARK
  for (const [x, y] of cells) ctx.fillRect(x - unit, y - unit, unit * 3, unit * 3)
  ctx.fillStyle = LIGHT
  for (const [x, y] of cells) ctx.fillRect(x, y, unit, unit)
}

// Contrast ratio of two #rrggbb colours (WCAG): 1 is none, 21 is black on white.
export function contrast (a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (hi + 0.05) / (lo + 0.05)
}
