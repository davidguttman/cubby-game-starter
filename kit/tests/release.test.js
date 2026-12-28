// Checks 23 and 24, and the hosting file, with no network:
//   23  what is installed is worked out from what the Cubby page loads; it holds every sound file the
//       game names, nothing that is only for tests or for making the game, and stays inside the budget
//   24  changed bytes need a new version: once VERSION has been released, the files must still equal it
//   hosting.toml says what the store needs of the host
// The release tool is Python (the host's build runs it), so these call python3.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parts } from '../main.js'
import { soundFiles } from '../instruments.js'
import { ROOT, read } from './stub.js'

const dir = fileURLToPath(ROOT)
const tool = (...args) => spawnSync('python3', ['kit/tools/release.py', ...args], { cwd: dir, encoding: 'utf8' })
const found = tool('graph')
const graph = found.status === 0 ? JSON.parse(found.stdout) : null

test('a new game cannot ship a feed pointing back to the sample site', () => {
  const check = spawnSync('python3', ['-B', '-c', `
import json, sys, tempfile
from pathlib import Path
sys.path.insert(0, 'kit/tools')
from release import feed

with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    host = root / 'hosting.toml'
    (root / 'game.toml').write_text('id = "glacier-run"\\ntitle = "Glacier Run"')
    host.write_text('hostnames = ["davidguttman.github.io/cubby-game-starter"]')
    try:
        feed(root)
    except ValueError as error:
        assert 'hosting.toml' in str(error)
    else:
        raise AssertionError('feed still links to the sample game')
    host.write_text('hostnames = ["studio.example/games/glacier"]')
    game, = json.loads(feed(root))
    assert game['manifest_url'] == 'https://studio.example/games/glacier/arcade/manifest.json'
`], { cwd: dir, encoding: 'utf8' })
  assert.equal(check.status, 0, check.stderr)
})

test('what is installed is worked out from what the Cubby page loads, and every file of it is in the game', () => {
  assert.equal(found.status, 0, found.stderr)
  for (const name of ['play.html', 'kit/cubby.js', 'kit/main.js', 'kit/core/sdk.js', 'src/game.js', 'src/draw.js', 'src/sounds.js']) assert.ok(graph.files.includes(name), name + ' is loaded by the Cubby page and must be installed')
})

test('every sound and music file the game names is installed', () => {
  const lost = soundFiles(parts.sounds).filter(file => !graph.files.includes(file))
  assert.deepEqual(lost, [], 'named in src/sounds.js and not in the release: silent once installed')
})

test('nothing is installed that is only for tests, for the browser page, or for making the game', () => {
  const stray = graph.files.filter(name => /^(tests\/|kit\/tests\/|kit\/tools\/|audio\/source\/|art\/src\/|releases\/|dist\/)|^index\.html$|^kit\/(bot|capture)\.js$/.test(name))
  assert.deepEqual(stray, [])
})

test('the release is inside its budget of files and bytes', () => {
  assert.ok(graph.files.length <= graph.budget.files, `${graph.files.length} files are installed, and the most is ${graph.budget.files}: pack pictures into one sheet`)
  assert.ok(graph.bytes <= graph.budget.bytes, `${graph.bytes} bytes are installed, and the most is ${graph.budget.bytes}`)
})

test('changed bytes need a new version: the files still equal the release of this VERSION, and every older release is intact', () => {
  if (!existsSync(new URL('releases/', ROOT))) return // never released: nothing to compare with yet
  if (!graph.released) { // older releases exist and this version is new: they at least must be whole
    const kept = tool('check'); assert.match(kept.stderr + kept.stdout, /Missing current snapshot|files match/, kept.stderr)
    return
  }
  const kept = tool('check')
  assert.equal(kept.status, 0, kept.stderr.trim() + '\nRaise VERSION (and the constant in src/game.js), then: python3 kit/tools/release.py prepare')
})

test('hosting.toml gives the store what it needs of the host', () => {
  const text = read('hosting.toml').replace(/^\s*#.*$/gm, '')
  assert.match(text, /build\s*=\s*"python3 kit\/tools\/release\.py build"/, 'the host builds the site with the release tool, which refuses changed bytes with no new version')
  assert.match(text, /publish\s*=\s*"dist\/site"/)
  assert.match(text, /path\s*=\s*"\/\*"\s*\n\s*name\s*=\s*"Access-Control-Allow-Origin"\s*\n\s*value\s*=\s*"\*"/, 'without this the store cannot install the game')
  assert.match(text, /path\s*=\s*"\/releases\/\*"\s*\n\s*name\s*=\s*"Cache-Control"\s*\n\s*value\s*=\s*"[^"]*immutable[^"]*no-transform/, 'a released version is kept for ever and never rewritten')
  const fresh = /\[fresh\]\s*\n\s*value\s*=\s*"([^"]*)"\s*\n\s*paths\s*=\s*\[([^\]]*)\]/.exec(text)
  assert.ok(fresh, 'hosting.toml needs its [fresh] block')
  assert.match(fresh[1], /no-cache/); assert.match(fresh[1], /no-transform/, 'without no-transform the CDN rewrites pictures and their checksums fail')
  for (const path of ['/', '/*.html', '/*.js', '/*.png', '/kit/*', '/src/*', '/audio/*', '/art/*', '/arcade/*', '/discovery/*']) assert.ok(fresh[2].includes(`"${path}"`), `${path} must be asked for fresh each time`)
  assert.match(text, /hostnames\s*=\s*\[\s*"[a-z0-9.-]+(\/[A-Za-z0-9._~-]+)*"/, 'hostnames: the address the game is served from, a host or a host and path')
})
