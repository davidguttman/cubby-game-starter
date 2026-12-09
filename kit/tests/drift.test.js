// Check 1: the kit's files in this game are exactly the ones the kit wrote.
// `kit install <game> --check`, run from a kit checkout, compares against the kit itself; this test
// needs no checkout, so it runs anywhere the game does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseToml } from '../toml.js'
import { ROOT, read } from './stub.js'

const manifest = JSON.parse(read('kit/manifest.json'))
const sha = (path) => createHash('sha256').update(readFileSync(new URL(path, ROOT))).digest('hex')
function walk (dir) {
  return readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? walk(dir + entry.name + '/') : [dir + entry.name])
}

test('every kit file is byte for byte what the kit installed', () => {
  assert.equal(manifest.name, 'cubby-kit')
  const changed = Object.entries(manifest.files).filter(([path, hash]) => {
    try { return sha(path) !== hash } catch (_) { return true }
  }).map(([path]) => path)
  assert.deepEqual(changed, [], 'changed or missing; run `kit install` instead of editing these')
})

test('nothing has been added to kit/', () => {
  const extra = walk('kit/').filter(path => path !== 'kit/manifest.json' && !(path in manifest.files))
  assert.deepEqual(extra, [], 'game code lives in src/, not kit/')
})

test('the pages were written for the id, title and canvas in game.toml', () => {
  const facts = parseToml(read('game.toml'))
  assert.deepEqual({ id: facts.id, title: facts.title, canvas: facts.canvas }, manifest.game, 'run `kit install` after changing game.toml')
})

test('the Cubby Buddy shell in kit/shell/ is byte for byte its own manifest', () => {
  const shell = JSON.parse(read('kit/shell/manifest.json'))
  assert.equal(shell.name, 'cubby-buddy-shell')
  for (const [name, hash] of Object.entries(shell.files)) assert.equal(sha('kit/shell/' + name), hash, name)
  const extra = walk('kit/shell/').filter(path => path !== 'kit/shell/manifest.json' && !(path.slice('kit/shell/'.length) in shell.files))
  assert.deepEqual(extra, [], 'nothing beside the shell\'s own files')
})

test('index.html mounts the Cubby Buddy shell, and ?bare and the tools\' flags give the bare canvas', () => {
  const index = read('index.html')
  assert.match(index, /import\('\.\/kit\/shell\/src\/shell\.js'\)/, 'the page imports the shell')
  assert.match(index, /mountShell\(\{ canvas: document\.getElementById\('screen'\), buttonMap: \{ select: 'start' \}/, 'the page mounts it on the game\'s canvas, select as start')
  assert.ok(index.indexOf('mountShell(') < index.indexOf("import('./kit/main.js')"), 'mounted before the game is imported')
  const rule = index.match(/window\.kitBare = (\/.*\/)\.test\(location\.search\)/)
  assert.ok(rule, 'the page decides bare from the query')
  const bare = new Function('return ' + rule[1])()
  for (const q of ['?bare', '?capture&trailer&seed=7', '?bot=20', '?bot=20&capture&pace=2', '?trailer']) assert.ok(bare.test(q), q)
  for (const q of ['', '?silent', '?reset&seed=3', '?silent&barely', '?seed=7']) assert.ok(!bare.test(q), q)
})

test('Cubby\'s host files are the recorded commit\'s', () => {
  const core = JSON.parse(read('kit/core/CORE.json'))
  assert.equal(core.commit, manifest.core)
  for (const [name, hash] of Object.entries(core.files)) assert.equal(sha('kit/core/' + name), hash, name)
})
