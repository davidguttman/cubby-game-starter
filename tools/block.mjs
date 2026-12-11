// Draws each block sketch in src/layout.js (BLOCKS) as a flat-colour PNG: art/src/<name>-block.png, about 1280 pixels wide (the canvas times a whole number: 1440 for 360x240).
// Give it to the image model as a reference with the approved mock, and ask it to paint the room in the mock's style
// "following the layout of the block sketch exactly", then shrink the painting to the canvas size.
//   node tools/block.mjs            every sketch          node tools/block.mjs ground    one
// No dependencies: the PNG is written with Node's zlib.
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { BLOCKS, CANVAS } from '../src/layout.js'

const SCALE = Math.round(1280 / CANVAS[0])
const [W, H] = [CANVAS[0] * SCALE, CANVAS[1] * SCALE]
const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))

function png (pixels) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8)
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length); return out
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2
  const raw = Buffer.alloc((W * 3 + 1) * H)
  for (let y = 0; y < H; y++) pixels.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function sketch (blocks) {
  const pixels = Buffer.alloc(W * H * 3)
  const fill = (x0, y0, x1, y1, c) => {
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) pixels.set(c, (y * W + x) * 3)
  }
  for (const b of blocks) {
    const [x0, y0, x1, y1] = [b.x, b.y, b.x + b.w, b.y + b.h].map(v => Math.round(v * SCALE))
    if (b.keep) { // an outline only: the sprite stands here, so the painting stays plain inside it
      const c = [255, 255, 255]; const t = SCALE
      fill(x0, y0, x1, y0 + t, c); fill(x0, y1 - t, x1, y1, c); fill(x0, y0, x0 + t, y1, c); fill(x1 - t, y0, x1, y1, c)
    } else fill(x0, y0, x1, y1, rgb(b.color))
  }
  return png(pixels)
}

const wanted = process.argv.slice(2)
mkdirSync(new URL('../art/src/', import.meta.url), { recursive: true })
for (const [name, blocks] of Object.entries(BLOCKS)) {
  if (wanted.length && !wanted.includes(name)) continue
  writeFileSync(new URL(`../art/src/${name}-block.png`, import.meta.url), sketch(blocks))
  console.log(`art/src/${name}-block.png  ${W}x${H}: ${blocks.map(b => b.name).join(', ')}`)
}
