// The withdrawn-owner-without-provable-member bucket: what evidence do rows carry, and why
// did member-owner-resolution refuse them?
import Database from "better-sqlite3"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.relationship_type k, r.target_external leaf, r.metadata md, sf.relative_path f
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='withdrawn-owner-without-provable-member'
`).all(pid) as any[]
console.log("rows:", rows.length)
const keys: Record<string, number> = {}
for (const r of rows) for (const k of Object.keys(JSON.parse(r.md ?? "{}"))) keys[k] = (keys[k] ?? 0) + 1
console.log("metadata keys:", JSON.stringify(keys))
const samples = rows.slice(0, 8).map((r) => ({ k: r.k, leaf: r.leaf, f: r.f, md: JSON.parse(r.md ?? "{}") }))
console.log(JSON.stringify(samples, null, 1).slice(0, 3000))
db.close()
