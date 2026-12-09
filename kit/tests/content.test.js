// Checks 8 and 9 on src/content.js, the one place a game's content lives:
//   8  every row has the declared shape, and no test keeps a second copy of the content
//   9  every row brings one new thing that no other row brings; no two rows ask the player for the
//      same thing; nothing is needed before the row that teaches it
// A row:  { id, lesson, adds, uses, asks?, needs?, hint?, means?, shot? }   (anything else on it belongs to the game)
//   asks    what this row asks of the player, as a word or a list (the inputs, the prompt): two rows
//           with the same asks are the same level built twice
//   needs   things the player must already have met: each must be the `adds` of an earlier row
import test from 'node:test'
import assert from 'node:assert/strict'
import { parts } from '../main.js'
import { read, walk, code } from './stub.js'

const rows = parts.content.CONTENT
const key = (v) => JSON.stringify(Array.isArray(v) ? [...v].map(String).sort() : String(v))

test('every content row says what lesson it teaches and the one new thing it adds', () => {
  for (const row of rows) {
    assert.ok('lesson' in row && (row.lesson === null || (typeof row.lesson === 'string' && row.lesson.trim())), `row "${row.id}" needs a lesson (the curriculum id, or null until there is one)`)
    assert.ok(typeof row.adds === 'string' && row.adds.trim(), `row "${row.id}" needs "adds": the one new thing it brings`)
  }
  const seen = new Map(); const twice = []
  for (const row of rows) { const k = row.adds.trim().toLowerCase(); if (seen.has(k)) twice.push(`"${row.id}" adds what "${seen.get(k)}" already added: ${row.adds}`); else seen.set(k, row.id) }
  assert.deepEqual(twice, [], 'a row that adds nothing new is the row before it again')
})

test('no two rows ask the player for the same thing', () => {
  const seen = new Map(); const twice = []
  for (const row of rows) {
    if (row.asks === undefined) continue
    const k = key(row.asks)
    if (seen.has(k)) twice.push(`"${row.id}" asks what "${seen.get(k)}" asks: ${JSON.stringify(row.asks)}`); else seen.set(k, row.id)
  }
  assert.deepEqual(twice, [], 'the same inputs twice is the same level twice')
})

test('nothing is needed before the row that teaches it', () => {
  const taught = new Set(); const early = []
  for (const row of rows) {
    for (const need of row.needs || []) if (!taught.has(String(need).trim().toLowerCase())) early.push(`"${row.id}" needs "${need}", which no earlier row adds`)
    taught.add(row.adds.trim().toLowerCase())
  }
  assert.deepEqual(early, [])
})

test('rows that say what their picture means each say something different', () => {
  const seen = new Map(); const bad = []
  for (const row of rows) {
    if (row.shot !== undefined && !Array.isArray(row.shot)) bad.push(`"${row.id}": shot is a list of moves`)
    if (row.means === undefined) continue
    if (typeof row.means !== 'string' || !row.means.trim()) { bad.push(`"${row.id}": means is a sentence`); continue }
    const k = row.means.trim().toLowerCase()
    if (seen.has(k)) bad.push(`"${row.id}" means what "${seen.get(k)}" means: a reader could not tell their pictures apart`); else seen.set(k, row.id)
  }
  assert.deepEqual(bad, [])
})

test('the tests keep no second copy of the content', () => {
  const ids = rows.map(r => r.id); const copies = []
  for (const path of walk('tests/').filter(p => /\.m?js$/.test(p))) {
    const text = code(read(path))
    // a list literal that names most of the row ids is the content written out again
    for (const m of text.matchAll(/\[[^\[\]]{0,2000}\]/g)) {
      const named = ids.filter(id => new RegExp(`(['"\`])${id}\\1`).test(m[0])).length
      if (ids.length >= 3 && named >= Math.ceil(ids.length * 0.8)) copies.push(`${path} lists ${named} of the ${ids.length} rows by id`)
    }
  }
  assert.deepEqual(copies, [], 'read the rows from src/content.js: a second list goes stale and breaks tests for no reason')
})
