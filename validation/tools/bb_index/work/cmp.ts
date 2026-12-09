import Database from "better-sqlite3"
import { copyFileSync } from "node:fs"
import { findDb } from "./dbstate"
const db = findDb(process.argv[2] ?? "")
const d = new Database(db!, { readonly: true })
for (const t of ["brain_symbol","brain_relationship","brain_file","brain_project_meta","brain_project_health","brain_index_status"]) {
  const cols = (d.prepare(`PRAGMA table_xinfo(${t})`).all() as any[]).filter((c:any)=>c.hidden!==1).map((c:any)=>c.name)
  const rows = d.prepare(`SELECT ${cols.map(c=>`"${c}"`).join(",")} FROM "${t}" ORDER BY 1 LIMIT 3`).all() as any[]
  console.log(`\n== ${t} == cols(${cols.length})`)
  for (const r of rows) {
    const s = JSON.stringify(r)
    console.log("  " + (s.length > 700 ? s.slice(0,700)+"…" : s))
  }
}
