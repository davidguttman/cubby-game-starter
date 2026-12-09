// Scripted moments the game plays by itself: a list of steps run on game time.
//   { dur, on(), run(progress 0..1), end() }   a timed step
//   { until(), max, on, run, end }             waits for until() to be true, but never longer than max
// A step with neither dur nor until runs at once. Time comes only from tick(), so a scene freezes
// with the game, and clear() drops it for good.
const LONGEST = 9000

export function createScenes () {
  let scene = null
  return {
    get active () { return !!scene },
    get step () { return scene ? scene.i : -1 },
    play (steps) { scene = { steps: [...steps], i: 0, t: 0, on: false } },
    // Adds steps right after the one now playing.
    after (...steps) { if (scene) scene.steps.splice(scene.i + 1, 0, ...steps) },
    clear () { scene = null },
    tick (ms) {
      const sc = scene
      if (!sc) return
      let left = ms
      while (sc.i < sc.steps.length) {
        const s = sc.steps[sc.i]
        if (!sc.on) { sc.on = true; sc.t = 0; if (s.on) s.on() }
        if (scene !== sc) return // the step cleared or replaced the scene
        sc.t += left; left = 0
        const dur = s.dur || 0
        if (s.run) s.run(dur ? Math.min(1, sc.t / dur) : 1)
        const over = s.until ? (s.until() || sc.t >= (s.max || LONGEST)) : sc.t >= dur
        if (!over) return
        if (s.end) s.end()
        if (scene !== sc) return
        sc.i++; sc.on = false
        if (dur || s.until) return
      }
      scene = null
    }
  }
}
