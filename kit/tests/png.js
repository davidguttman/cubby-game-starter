// Reads a PNG into pixels with nothing but Node: enough for the art checks to run in any game and
// in CI with no packages. 8-bit colour, not interlaced, RGB or RGBA or palette or grey.
//   readPng(bytes) -> { width, height, data }   data is RGBA, four bytes a pixel
import { inflateSync } from 'node:zlib'

export function readPng (bytes) {
  const b = Buffer.from(bytes)
  if (b.readUInt32BE(0) !== 0x89504e47) throw Error('not a PNG')
  let at = 8; let head = null; let palette = null; let trans = null; const parts = []
  while (at < b.length) {
    const size = b.readUInt32BE(at); const type = b.toString('latin1', at + 4, at + 8); const body = b.subarray(at + 8, at + 8 + size)
    if (type === 'IHDR') head = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] }
    else if (type === 'PLTE') palette = body
    else if (type === 'tRNS') trans = body
    else if (type === 'IDAT') parts.push(body)
    else if (type === 'IEND') break
    at += size + 12
  }
  if (!head || head.depth !== 8 || head.interlace) throw Error('only 8-bit PNGs that are not interlaced can be checked')
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head.color]
  const { width, height } = head; const stride = width * channels; const raw = inflateSync(Buffer.concat(parts)); const px = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]; const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? px[y * stride + x - channels] : 0; const up = y ? px[(y - 1) * stride + x] : 0; const corner = y && x >= channels ? px[(y - 1) * stride + x - channels] : 0
      let add = 0
      if (filter === 1) add = left; else if (filter === 2) add = up; else if (filter === 3) add = (left + up) >> 1
      else if (filter === 4) { const p = left + up - corner; const a = Math.abs(p - left); const c = Math.abs(p - up); const d = Math.abs(p - corner); add = a <= c && a <= d ? left : c <= d ? up : corner }
      px[y * stride + x] = (line[x] + add) & 255
    }
  }
  const data = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    let r, g, bl, a = 255
    if (head.color === 6) { r = px[i * 4]; g = px[i * 4 + 1]; bl = px[i * 4 + 2]; a = px[i * 4 + 3] } else if (head.color === 2) { r = px[i * 3]; g = px[i * 3 + 1]; bl = px[i * 3 + 2] } else if (head.color === 3) { const k = px[i]; r = palette[k * 3]; g = palette[k * 3 + 1]; bl = palette[k * 3 + 2]; a = trans && k < trans.length ? trans[k] : 255 } else if (head.color === 4) { r = g = bl = px[i * 2]; a = px[i * 2 + 1] } else { r = g = bl = px[i] }
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = bl; data[i * 4 + 3] = a
  }
  return { width, height, data }
}

// One sprite off a sheet: { width, height, data }.
export function crop (png, [x, y, w, h]) {
  const data = Buffer.alloc(w * h * 4)
  for (let row = 0; row < h; row++) png.data.copy(data, row * w * 4, ((y + row) * png.width + x) * 4, ((y + row) * png.width + x + w) * 4)
  return { width: w, height: h, data }
}
