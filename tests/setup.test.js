import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// Run the real setup command on synthetic release headers, never on this game's history.
function sample (t, ids, extra = '', gameId = 'new-game') {
  const dir = mkdtempSync(join(tmpdir(), 'cubby-setup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const path of ['tools/setup.mjs', 'tools/pages/index.html', 'tools/pages/play.html', 'kit/toml.js', 'kit/canvas.js']) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    copyFileSync(new URL('../' + path, import.meta.url), join(dir, path))
  }
  writeFileSync(join(dir, 'game.toml'), 'id = ' + JSON.stringify(gameId) + '\ntitle = "New Game"\ncanvas = [360, 240]\n' + extra)
  writeFileSync(join(dir, 'kit/manifest.json'), '{"files":{}}')
  for (const [i, id] of ids.entries()) {
    const release = join(dir, 'releases', '0.' + i + '.0')
    mkdirSync(release, { recursive: true })
    writeFileSync(join(release, 'manifest.json'), JSON.stringify({ id }))
  }
  const read = path => readFileSync(join(dir, path), 'utf8')
  const result = spawnSync(process.execPath, ['tools/setup.mjs'], { cwd: dir, encoding: 'utf8' })
  return { result, read }
}

test('setup applies the same 80-character string ID limit as Cubby', t => {
  assert.equal(sample(t, [], '', 'a'.repeat(80)).result.status, 0)
  for (const id of ['a'.repeat(81), 123]) {
    const { result } = sample(t, [], '', id)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /game.toml: id/)
  }
})

test('setup refuses a mismatched release before writing pages or changing any manifests', t => {
  for (const id of ['lantern-path', 'another-game']) {
    const { result, read } = sample(t, ['new-game', id])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /releases\/0\.1\.0/)
    assert.ok(result.stderr.includes(id))
    assert.match(result.stderr, id === 'lantern-path' ? /without the Lantern Path sample releases/ : /Keep the original id/)
    assert.equal(read('kit/manifest.json'), '{"files":{}}')
    assert.equal(read('releases/0.1.0/manifest.json'), JSON.stringify({ id }))
    for (const page of ['index.html', 'play.html']) assert.throws(() => read(page), { code: 'ENOENT' })
  }
})

test('setup accepts a new copy without snapshots and a game retaining its own and declared legacy IDs', t => {
  for (const ids of [[], ['old-game', 'new-game']]) {
    const { result, read } = sample(t, ids, 'legacy_ids = ["old-game"]')
    assert.equal(result.status, 0, result.stderr)
    assert.equal(JSON.parse(read('kit/manifest.json')).game.id, 'new-game')
  }
})
