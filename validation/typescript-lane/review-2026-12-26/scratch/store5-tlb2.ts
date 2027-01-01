import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.relationship_type k, r.target_external leaf, r.metadata md, ss.file_id AS srcFile, ss.name AS srcName, sf.relative_path f
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='terminal-local-binding'
`).all(pid) as any[]
let sameFileSym = 0, paramNamed = 0, other = 0
const samples: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const leaf = String(r.leaf ?? "").split(":").pop()
  const hits = db.prepare(`SELECT s.id, s.symbol_type, s.is_declaration, s.name FROM brain_symbol s WHERE s.project_id=? AND s.file_id=? AND s.name=?`).all(pid, r.srcFile, leaf) as any[]
  if (hits.length > 0) {
    sameFileSym++
    if (samples.length < 12) samples.push(`${leaf} (${md.bindingKind}) -> ${hits.map((h:any)=>h.symbol_type).join(",")} @ ${r.f} in ${r.srcName}`)
  } else if (md.bindingKind === "parameter") paramNamed++
  else other++
}
console.log("terminal-local-binding rows:", rows.length, "| same-file symbol exists:", sameFileSym, "| param no symbol:", paramNamed, "| other:", other)
console.log(JSON.stringify(samples, null, 1))
db.close()
