import test from 'node:test'
import assert from 'node:assert/strict'
import { openTurns } from '../examples/turns.js'

// Keep this runnable even in a freshly copied game with no Cubby nearby.
function player () {
  const events = {}
  return {
    status: 'online',
    on (name, handler) { events[name] = handler },
    emit (name, value) { events[name](value) },
    send (command) { this.other.emit('message', command); return true }
  }
}

test('headless example: only valid alternating moves advance the same game on both sides', async () => {
  assert.equal(await openTurns(null), null)
  const host = player(); const guest = player()
  host.other = guest; guest.other = host
  const a = await openTurns({ available: true, open: async () => host })
  const b = await openTurns({ available: true, open: async () => guest })
  assert.equal(a.play(1), false)
  host.emit('connected', { asHost: true })
  guest.emit('connected', { asHost: false })
  assert.equal(b.play(1), false)
  assert.equal(a.play(3), false)
  assert.equal(a.play(2), true)
  assert.equal(a.play(1), false)
  guest.emit('message', { turn: 0, add: 2 }) // duplicate
  host.emit('message', null)
  host.emit('message', { turn: 1, add: 0 })
  host.emit('message', { turn: 3, add: 1 })
  assert.equal(a.total, 2)
  assert.equal(b.total, 2)
  guest.send = () => false
  assert.equal(b.play(1), false)
  assert.equal(b.total, 2)
  guest.send = host.send
  for (const side of [b, a, b, a]) assert.equal(side.play(2), true)
  assert.equal(a.total, 10)
  assert.equal(b.total, 10)
  assert.equal(b.play(1), false)
})
