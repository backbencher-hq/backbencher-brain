// Round-5 baseline: TS-source rows by (kind x policy x resolved/unresolved).
import Database from "better-sqlite3"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.relationship_type k, r.target_symbol_id IS NOT NULL AS res,
         COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'-') bp, count(*) c
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
   GROUP BY 1,2,3 ORDER BY 1, 4 DESC
`).all(pid) as any[]
const byKind: Record<string, { resolved: number; unresolved: number }> = {}
console.log("kind | policy | resolved | unresolved")
for (const r of rows) {
  if (!byKind[r.k]) byKind[r.k] = { resolved: 0, unresolved: 0 }
  if (r.res) byKind[r.k].resolved += r.c
  else byKind[r.k].unresolved += r.c
  console.log(`${r.k} | ${r.bp} | ${r.res ? r.c : 0} | ${r.res ? 0 : r.c}`)
}
console.log("\nSUMMARY:")
for (const [k, v] of Object.entries(byKind)) console.log(`${k}: resolved ${v.resolved}, unresolved ${v.unresolved}`)
db.close()
