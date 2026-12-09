// The scripted player, in the real page at real speed: add ?bot to the browser page's address.
// It plays tests/player.js from wherever the page opened (the title, or a #password) to the end on a
// throwaway save with no sound, then leaves what it measured in window.botReport and marks the page
// <html data-bot="ok"> or "failed". One look at botReport answers: did it finish, were there errors,
// how many requests, what frame rate, which sounds and tracks were asked for (report.sound).
import { soundSummary } from './audio.js'

// With a recorder (the page was opened with ?bot&capture) it becomes a take: it records picture and
// sound from the first frame, waits `lead` ms on the opening screen so the title's tune is on the
// recording before any press, plays at a pace a person can follow, waits `tail` ms after the end,
// and stops the recording. report.clip then says what was recorded and report.presses and report.log
// say what should be on it; the file itself is window.kitCapture.base64. `kit clip` measures it.
export function runBot ({ win, game, next, limit = 120000, every = 6, pace = null, recorder = null, lead = 3000, tail = 2500 }) {
  // a take is played at a pace a person can follow: a press every 45 frames, or the game's own pace (?pace=12 for one that walks)
  if (recorder) every = pace || Math.max(every, 45)
  const errors = win.kitErrors || []
  const report = { done: false, ok: false, why: null, ended: false, moves: 0, frames: 0, ms: 0, fps: 0, slowest: 0, requests: null, sound: null, clip: null, presses: [], log: null, errors, version: game.version }
  let first = null; let last = null; let held = null; let ending = null
  const card = () => (game.audio.context ? game.audio.context.currentTime : null)
  if (recorder) {
    try { report.clip = { type: recorder.start(), at: card(), bytes: 0, seconds: 0 } } catch (error) { errors.push('recording: ' + String(error && error.message || error)) }
  }
  // Ends the take: the recording is closed first, so the report is whole when the page is marked done.
  function wrap (why) {
    if (!recorder || !report.clip || ending === 'closing') { if (ending !== 'closing') finish(why); return }
    ending = 'closing'; const from = report.clip.at; const to = card()
    Promise.resolve().then(() => recorder.stop()).then(text => {
      report.clip.bytes = Math.floor(text.length * 3 / 4); report.clip.seconds = from === null || to === null ? null : to - from
    }, error => { errors.push('recording: ' + String(error && error.message || error)) }).then(() => finish(why))
  }
  function finish (why) {
    if (report.done) return
    if (held) { game.release(held); held = null }
    report.done = true; report.why = why
    report.ended = !!game.state.ended
    const audio = game.audio
    report.log = audio.log.slice()
    report.sound = { ...soundSummary(audio.log), state: audio.state, card: audio.context ? audio.context.state : null, playing: audio.playing, volume: audio.volume ?? null, speakers: audio.speakers ?? null, missing: audio.missing || [] }
    report.fps = report.ms > 0 ? Math.round((report.frames - 1) / report.ms * 10000) / 10 : 0
    report.ms = Math.round(report.ms); report.slowest = Math.round(report.slowest)
    try { report.requests = win.performance.getEntriesByType('resource').length } catch (_) {}
    report.ok = why === null && report.ended && errors.length === 0
    win.botReport = report
    try { win.document.documentElement.setAttribute('data-bot', report.ok ? 'ok' : 'failed') } catch (_) {}
  }
  function frame (now) {
    if (report.done) return
    if (first === null) first = now; else report.slowest = Math.max(report.slowest, now - last)
    last = now; report.frames++; report.ms = now - first
    try {
      if (held) { game.release(held); held = null } else if (report.frames % every === 0) {
        const state = game.state
        if (state.ended) {
          if (!recorder) return finish(null)
          if (ending === null) ending = now
          if (ending !== 'closing' && now - ending >= tail) return wrap(null)
        } else if (!recorder || report.ms >= lead) {
          const button = next(state)
          if (button) { game.press(button); held = button; report.moves++; if (recorder) report.presses.push({ button, at: card(), time: state.time ?? null, screen: state.screen }) }
        }
      }
    } catch (error) { errors.push(String(error && error.message || error)); return wrap('the game threw') }
    if (report.ms > limit && ending !== 'closing') return wrap(`not finished after ${Math.round(limit / 1000)} s`)
    win.requestAnimationFrame(frame)
  }
  win.botReport = report
  win.requestAnimationFrame(frame)
  if (win.setTimeout) win.setTimeout(() => { if (report.frames < 2) wrap('the window is getting no frames: it is hidden or behind another') }, 4000)
  return report
}
