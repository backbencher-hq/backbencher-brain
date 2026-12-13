const D = require('better-sqlite3')
const db = new D(process.argv[2], { readonly: true })
const L = process.argv[3]
const q = (s, ...a) => db.prepare(s).all(...a)
const EX = `(COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true'))`
const POL = `json_extract(r.metadata,'$.bindingPolicy')`
console.log(`== ${L}: unbound rows grouped by (kind, policy, has-external-flag)`)
for (const r of q(`SELECT r.relationship_type kind, COALESCE(${POL},'<none>') policy,
   CASE WHEN ${EX} THEN 'ext' ELSE '-' END ext, COUNT(*) n
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
   JOIN brain_file f ON f.id=s.file_id WHERE f.language=? AND r.target_symbol_id IS NULL
   GROUP BY kind,policy,ext ORDER BY n DESC LIMIT 25`, L)) console.log(' ', r.kind.padEnd(12), String(r.n).padStart(6), r.ext, r.policy)
console.log(`\n== ${L}: what does an unbound row NAME (target_external samples by kind)`)
for (const k of ['uses', 'overrides', 'implements', 'calls']) {
  const rows = q(`SELECT r.target_external, r.metadata, f.relative_path FROM brain_relationship r
    JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
    WHERE f.language=? AND r.target_symbol_id IS NULL AND r.relationship_type=? LIMIT 4`, L, k)
  if (rows.length) {
    console.log(`  -- ${k}`)
    for (const r of rows) console.log('    target:', JSON.stringify(r.target_external), '| file:', r.relative_path, '| md:', (r.metadata || '').slice(0, 110))
  }
}
