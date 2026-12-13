const D = require('better-sqlite3')
const db = new D(process.argv[2], { readonly: true })
const L = process.argv[3]
const q = (s, ...a) => db.prepare(s).all(...a)
const EX = `(COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true'))`
const POL = `json_extract(r.metadata,'$.bindingPolicy')`

// The population the instrument calls UNEXPLAINED: no external flag and no policy.
const rows = q(`SELECT r.relationship_type kind, r.target_external tgt, r.metadata md, f.relative_path path
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language=? AND r.target_symbol_id IS NULL AND NOT ${EX} AND ${POL} IS NULL`, L)

console.log(`UNEXPLAINED population for ${L}: ${rows.length} rows`)
const sig = new Map()
for (const r of rows) {
  let j = {}
  try { j = JSON.parse(r.md || '{}') } catch {}
  const flags = [
    j.clojureSpecific ? 'clj' : '',
    j.isGeneralCall ? 'generalCall' : '',
    j.isFieldAccess ? 'fieldAccess' : '',
    j.owner ? 'owner:' + j.owner : '',
    j.ownerAbsent ? 'ownerAbsent' : '',
    j.isNamespaceExport ? 'nsExport' : '',
    j.syntheticSource ? 'synthetic' : '',
    j.isLibraryDep ? 'libDep' : '',
    j.callArity !== undefined ? 'arity' : '',
  ].filter(Boolean).join('|') || '<no-discriminator>'
  const k = `${r.kind} :: ${flags}`
  sig.set(k, (sig.get(k) || 0) + 1)
}
for (const [k, n] of [...sig.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(6)} ${k}`)

console.log('\nsample targets of the largest bucket:')
const top = [...sig.entries()].sort((a, b) => b[1] - a[1])[0][0]
let shown = 0
for (const r of rows) {
  let j = {}
  try { j = JSON.parse(r.md || '{}') } catch {}
  const flags = [
    j.clojureSpecific ? 'clj' : '',
    j.isGeneralCall ? 'generalCall' : '',
    j.isFieldAccess ? 'fieldAccess' : '',
    j.owner ? 'owner:' + j.owner : '',
    j.ownerAbsent ? 'ownerAbsent' : '',
    j.isNamespaceExport ? 'nsExport' : '',
    j.syntheticSource ? 'synthetic' : '',
    j.isLibraryDep ? 'libDep' : '',
    j.callArity !== undefined ? 'arity' : '',
  ].filter(Boolean).join('|') || '<no-discriminator>'
  if (`${r.kind} :: ${flags}` !== top) continue
  console.log(`    ${r.kind} target=${JSON.stringify(r.tgt)} file=${r.path}`)
  if (++shown >= 8) break
}
