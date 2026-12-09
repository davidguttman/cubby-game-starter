// Game time. It moves only when the game steps, so pause, sleep and a hidden tab all freeze it.
// Rules never read the wall clock: waits go through after() or sleep().
// reset() starts a new generation: nothing booked before it can ever fire.
export function createClock () {
  let now = 0; let gen = 0; let order = 0; let timers = []
  function after (ms, fn) {
    const timer = { at: now + Math.max(0, ms), order: order++, fn }
    timers.push(timer)
    return () => { timers = timers.filter(t => t !== timer) }
  }
  return {
    get now () { return now },
    get gen () { return gen },
    get waiting () { return timers.length },
    after,
    // A wait on the game clock. After reset() it never resolves.
    sleep: (ms) => new Promise(resolve => { after(ms, resolve) }),
    tick (ms) {
      now += ms
      for (;;) {
        const due = timers.filter(t => t.at <= now).sort((a, b) => a.at - b.at || a.order - b.order)[0]
        if (!due) return
        timers = timers.filter(t => t !== due)
        due.fn()
      }
    },
    reset () { gen++; timers = [] }
  }
}
