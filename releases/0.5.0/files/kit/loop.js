// The loop. Rules run in fixed steps of 1/60 s however fast frames arrive. The next frame is booked
// before anything else happens, so an error while stepping or drawing cannot stop the game.
export const STEP = 1000 / 60

export function createLoop ({ step, after, frames = null, longest = 100 }) {
  let acc = 0; let handle = null; let last = null
  function tick (ms) {
    acc += ms
    let n = 0
    while (acc >= STEP - 1e-6) { acc = Math.max(0, acc - STEP); n++; step(STEP) }
    if (after) after(n)
    return n
  }
  function frame (now) {
    handle = frames.request(frame)
    const ms = last === null ? 0 : Math.max(0, Math.min(longest, now - last))
    last = now
    tick(ms)
  }
  return {
    tick,
    get booked () { return handle !== null },
    start () { if (!frames || handle !== null) return; last = null; handle = frames.request(frame) },
    stop () { if (frames && handle !== null) frames.cancel(handle); handle = null; acc = 0 }
  }
}
