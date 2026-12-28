// The pause menu: two signs and no words. Carry on (the first) or leave (the second).
// Any direction chooses (there are two signs, side by side in the kit's own picture, stacked in some games'), A picks, B or Start carries on. Its picture is the game's own: sprites named pause-play and
// pause-exit on the sheet (or a drawPause exported by draw.js); the plain one below is the stand-in until then.
export const SIGNS = Object.freeze(['play', 'exit'])

// What a press does: { cursor, action } with action null, 'resume' or 'exit'.
export function pausePress (cursor, button) {
  if (button === 'left' || button === 'right' || button === 'up' || button === 'down') return { cursor: cursor ? 0 : 1, action: null } // two signs: every direction goes to the other
  if (button === 'b' || button === 'start') return { cursor, action: 'resume' }
  if (button === 'a') return { cursor, action: cursor === 0 ? 'resume' : 'exit' }
  return { cursor, action: null }
}

const PLAY = ['1000000', '1110000', '1111100', '1111111', '1111100', '1110000', '1000000']
const EXIT = ['1111000', '1001000', '1001010', '1000111', '1001010', '1001000', '1111000']

export function drawPause (ctx, frame) {
  const { W, H } = frame; const u = Math.max(1, Math.round(H / 120)) // centred, so inside the safe middle
  ctx.globalAlpha = 0.6; ctx.fillStyle = '#0c1410'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1
  // The game's own signs, once it has them: sprites named pause-play and pause-exit, the chosen one raised a little.
  const art = frame.art
  if (art && art.has('pause-play') && art.has('pause-exit')) {
    const [pw, ph] = art.size('pause-play'); const [ew] = art.size('pause-exit'); const space = 12 * u
    const x0 = Math.round((W - pw - ew - space) / 2); const base = Math.round(H / 2 + ph / 2)
    ;[['pause-play', x0, pw], ['pause-exit', x0 + pw + space, ew]].forEach(([name, x, w], n) => {
      const on = frame.paused.cursor === n
      ctx.globalAlpha = on ? 1 : 0.55; art.draw(ctx, name, x, base - ph - (on ? 3 * u : 0), { from: 'corner' }); ctx.globalAlpha = 1
      if (on) { ctx.fillStyle = '#fff4d6'; ctx.fillRect(x, base + 2 * u, w, 2 * u) }
    })
    return
  }
  const size = 28 * u; const gap = 16 * u; const top = Math.round((H - size) / 2); const left = Math.round((W - size * 2 - gap) / 2)
  ;[PLAY, EXIT].forEach((sign, n) => {
    const x = left + n * (size + gap); const on = frame.paused.cursor === n
    ctx.fillStyle = on ? '#fff4d6' : '#3a4a40'; ctx.fillRect(x - 2 * u, top - 2 * u, size + 4 * u, size + 4 * u)
    ctx.fillStyle = on ? '#2f6b3a' : '#1f2a24'; ctx.fillRect(x, top, size, size)
    ctx.fillStyle = on ? '#fff4d6' : '#8a9a8e'
    sign.forEach((row, r) => [...row].forEach((bit, c) => { if (bit === '1') ctx.fillRect(x + (7 + c * 2) * u, top + (7 + r * 2) * u, 2 * u, 2 * u) }))
  })
}
