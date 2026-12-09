// The small part of TOML that game.toml uses: `key = "text"`, `key = 12`, `key = true` and
// `key = [1, 2]`, with # comments, at the top or under one level of `[table]` (such as [listing]).
// Anything else is an error, so a typo cannot pass silently.
export function parseToml (text) {
  const out = {}; let into = out
  text.split(/\r?\n/).forEach((raw, n) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const table = /^\[([A-Za-z_][A-Za-z0-9_-]*)\]\s*(#.*)?$/.exec(line)
    if (table) { into = out[table[1]] = out[table[1]] || {}; return }
    const m = /^([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.+)$/.exec(line)
    if (!m) throw Error(`game.toml line ${n + 1}: expected key = value`)
    into[m[1]] = value(m[2].trim(), n + 1)
  })
  return out
}

function value (text, line) {
  if (text.startsWith('"')) {
    const m = /^("(?:[^"\\]|\\.)*")\s*(?:#.*)?$/.exec(text)
    if (!m) throw Error(`game.toml line ${line}: bad text value`)
    return JSON.parse(m[1])
  }
  const bare = text.replace(/\s+#.*$/, '').trim()
  if (bare === 'true' || bare === 'false') return bare === 'true'
  if (/^-?\d+$/.test(bare)) return Number(bare)
  if (/^\[.*\]$/.test(bare)) return bare.slice(1, -1).split(',').map(s => s.trim()).filter(Boolean).map(s => value(s, line))
  throw Error(`game.toml line ${line}: cannot read "${text}"`)
}

export const tomlText = (v) => JSON.stringify(String(v))
