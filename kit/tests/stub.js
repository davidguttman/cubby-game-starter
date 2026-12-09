// What the kit's tests stand a game on: a canvas that records what is drawn, stores that can be
// watched or broken, and a driver that plays the game with tests/player.js.
import { readFileSync, readdirSync } from 'node:fs'
import { memoryStore } from '../save.js'
import { STEP } from '../loop.js'

export const ROOT = new URL('../../', import.meta.url) // the game folder
export const read = (path) => readFileSync(new URL(path, ROOT), 'utf8')
// Every file under a folder of the game, as paths from the game folder.
export function walk (dir) {
  return readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? walk(dir + entry.name + '/') : [dir + entry.name])
}
// Code with its comments taken out, so a comment may say what the code must not do.
export const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// A canvas with no pixels. rects holds every fillRect with the colour it was drawn in; any other
// drawing call is counted. Text drawing is refused: games have no words on screen.
export function stubCanvas (width, height) {
  const rects = []; const calls = {}; const ops = []
  // An argument as text: pictures by name, so two frames that draw different pictures differ.
  const arg = (v) => (v && typeof v === 'object' ? (v.name || v.src || v.id || 'object') : v)
  const state = { fillStyle: '#000000', globalAlpha: 1, imageSmoothingEnabled: true }
  const ctx = new Proxy(state, {
    get (target, key) {
      if (key in target) return target[key]
      if (key === 'fillRect') return (x, y, w, h) => { rects.push({ x, y, w, h, color: target.fillStyle, alpha: target.globalAlpha }); ops.push(['fillRect', x, y, w, h, target.fillStyle, target.globalAlpha]) }
      if (key === 'fillText' || key === 'strokeText') return () => { throw Error('A game draws no text') }
      if (typeof key !== 'string') return undefined
      return (...args) => { calls[key] = (calls[key] || 0) + 1; ops.push([key, ...args.map(arg), target.globalAlpha]); return key === 'measureText' ? { width: 0 } : undefined }
    },
    set (target, key, value) { target[key] = value; return true }
  })
  // sig() is everything drawn since the last clear(), as one string: two frames look the same when it is equal.
  return { width, height, rects, calls, ops, getContext: () => ctx, clear () { rects.length = 0; ops.length = 0 }, sig: () => JSON.stringify(ops) }
}

// A store that remembers every call made on it.
export function spyStore (inner = memoryStore()) {
  const calls = []
  return {
    calls,
    get (key) { calls.push(['get', key]); return inner.get(key) },
    set (key, value) { calls.push(['set', key]); inner.set(key, value) },
    remove (key) { calls.push(['remove', key]); inner.remove(key) }
  }
}

// A store whose writes fail while broken is true.
export function flakyStore (inner = memoryStore()) {
  const store = {
    broken: true,
    get: (key) => inner.get(key),
    set (key, value) { if (store.broken) throw Error('The store refused the write'); inner.set(key, value) },
    remove: (key) => inner.remove(key)
  }
  return store
}

export function tap (game, button, ms = STEP * 2) { game.press(button); game.tick(ms); game.release(button); game.tick(ms) }

// Plays with the scripted player until the game says it has ended. Returns how many moves it took;
// throws if the end is not reached within max moves, so a stuck game fails instead of hanging.
export function drive (game, next, { max = 6000, each = null } = {}) {
  for (let n = 0; n < max; n++) {
    const state = game.state
    if (each) each(state, n)
    if (state.ended) return n
    const button = next(state)
    if (button) tap(game, button)
    else game.tick(STEP * 4)
  }
  throw Error(`The scripted player did not reach the end in ${max} moves`)
}

// The game's parts with every press and release that reaches the rules written down.
export function watched (parts) {
  const calls = []
  const game = {
    ...parts.game,
    createRules (kit) {
      const rules = parts.game.createRules(kit)
      return new Proxy(rules, {
        get (target, key) {
          if (key === 'press' || key === 'release') return (button) => { calls.push([key, button]); return target[key](button) }
          return Reflect.get(target, key)
        }
      })
    }
  }
  return { parts: { ...parts, game }, calls }
}

// Tells (check 12). The rules keep what counts as right, while the player must not be shown it, in
// state.secret. This plays the game from every password with several seeds, and redraws each frame
// that had a secret with a different secret in its place and no hint: the two pictures must be the
// same. Returns { looked, secrets, attempts, tells: [sentences] }.
export function findTells (parts, { assemble, size, next, words, seeds = [1, 2, 3, 4, 5, 6, 7, 8], perWalk = 40 }) {
  const [W, H] = size; const frames = []; let attempts = 0
  const view = { ...parts.draw, draw (ctx, frame) { if (frame.play && frame.play.secret != null && !frame.paused) frames.push(copy(frame)); return parts.draw.draw(ctx, frame) } }
  const copy = (frame) => ({ ...frame, events: [], save: JSON.parse(JSON.stringify(frame.save)), play: JSON.parse(JSON.stringify(frame.play)) }) // at once: the rules change their state in place
  const kept = []
  for (const seed of seeds) {
    for (const word of words) {
      frames.length = 0
      const game = assemble({ ...parts, draw: view }, { canvas: stubCanvas(W, H), saves: memoryStore(), seed, frames: null })
      game.start(); game.tick(STEP); if (word) { game.jump(word); game.tick(STEP) }
      const seen = new Set(); const mine = []
      const look = () => { for (const f of frames.splice(0)) { const k = JSON.stringify([f.play, f.hint]); if (!seen.has(k)) { seen.add(k); mine.push({ word, seed, frame: f }) } } }
      drive(game, next, { each: look }); look()
      const stride = Math.max(1, Math.ceil(mine.length / perWalk))
      kept.push(...mine.filter((_, i) => i % stride === 0 || i === mine.length - 1)) // the last is the frame before the commit
      attempts += (game.records.current ? game.records.current.events : (game.records.all().at(-1) || { events: [] }).events).filter(e => e.k === 'attempt').length
    }
  }
  const shape = (v) => (v && typeof v === 'object' ? Object.keys(v).sort().join(',') : typeof v)
  const secrets = [...new Map(kept.map(k => [JSON.stringify(k.frame.play.secret), k.frame.play.secret])).values()]
  const picture = (frame) => { const canvas = stubCanvas(W, H); parts.draw.draw(canvas.getContext('2d'), frame); return canvas.sig() }
  const tells = new Set(); const alone = new Set()
  for (const { word, frame } of kept) {
    const own = JSON.stringify(frame.play.secret)
    const others = secrets.filter(s => JSON.stringify(s) !== own && shape(s) === shape(frame.play.secret)).slice(0, 4)
    if (!others.length) { alone.add(`row "${frame.play.row}": every seed gave the same secret (${own}), so nothing could be compared`); continue }
    const plain = picture({ ...frame, hint: null })
    for (const other of others) {
      let changed
      try { changed = picture({ ...frame, hint: null, play: { ...frame.play, secret: other } }) !== plain } catch (e) { changed = true }
      if (changed) { tells.add(`row "${frame.play.row}" (from ${word || 'the title'}): the picture is different when the answer is ${JSON.stringify(other)} and not ${own}`); break }
    }
  }
  return { looked: kept.length, secrets, attempts, tells: [...tells], alone: [...alone] }
}
