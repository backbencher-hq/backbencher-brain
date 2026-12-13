import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const rows = db.prepare("SELECT framework_type f, COUNT(*) c FROM brain_file WHERE project_id=? AND framework_type IS NOT NULL AND framework_type NOT IN ('','unknown') GROUP BY framework_type ORDER BY c DESC").all(process.argv[3]) as any[]
console.log("framework_type values in the index:")
for (const r of rows) console.log(`  ${String(r.f).padEnd(24)} ${r.c}`)
console.log(`\ntotal: ${rows.length} distinct framework type(s)`)
