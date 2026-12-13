const D = require('better-sqlite3')
const db = new D(process.argv[2], { readonly: true })
const L = process.argv[3]
const q = (s, ...a) => db.prepare(s).all(...a)
const rows = q(`SELECT r.metadata md FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id WHERE f.language=? AND r.target_symbol_id IS NULL`, L)

const keys = new Map()
for (const r of rows) {
  let j = {}
  try { j = JSON.parse(r.md || '{}') } catch {}
  for (const k of Object.keys(j)) keys.set(k, (keys.get(k) || 0) + 1)
}
console.log(`provenance keys on unbound ${L} rows (n=${rows.length}):`)
for (const [k, n] of [...keys.entries()].sort((a, b) => b[1] - a[1]).slice(0, 26)) console.log(`  ${String(n).padStart(6)} ${k}`)

const shapes = new Map()
for (const r of rows) {
  let j = {}
  try { j = JSON.parse(r.md || '{}') } catch {}
  if (j.languageNamespace) {
    const v = 'languageNamespace=' + JSON.stringify(j.languageNamespace)
    shapes.set(v, (shapes.get(v) || 0) + 1)
  }
  if (j.owner) {
    const v = 'owner=' + j.owner
    shapes.set(v, (shapes.get(v) || 0) + 1)
  }
}
console.log('\nspecific provenance values:')
for (const [k, n] of [...shapes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${String(n).padStart(6)} ${k}`)
