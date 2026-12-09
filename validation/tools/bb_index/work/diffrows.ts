// Diff two captured DB snapshots row-by-row on the CONTENT columns of one table.
import Database from "better-sqlite3"
import { VOLATILE_COLUMNS } from "./state"
const [aPath, bPath, table] = process.argv.slice(2)
const A = new Database(aPath, { readonly: true })
const B = new Database(bPath, { readonly: true })
const cols = (A.prepare(`PRAGMA table_xinfo("${table}")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name)
const content = cols.filter((c) => !VOLATILE_COLUMNS.has(c))
const read = (db: any) => new Map((db.prepare(`SELECT ${content.map((c) => `"${c}"`).join(",")} FROM "${table}"`).all() as any[]).map((r) => [String(r.id ?? r.project_id), r]))
const ra = read(A), rb = read(B)
let n = 0
for (const [id, row] of ra) {
  const other = rb.get(id)
  if (!other) { console.log(`ONLY IN A: ${id}`); continue }
  const diffs = content.filter((c) => String(row[c]) !== String(other[c]))
  if (diffs.length) {
    n++
    if (n <= 6) {
      console.log(`\nDIFFERS: ${id.slice(-70)}`)
      for (const c of diffs) console.log(`   ${c}: A=${JSON.stringify(row[c])}\n        ${" ".repeat(c.length)}  B=${JSON.stringify(other[c])}`)
    }
  }
}
for (const id of rb.keys()) if (!ra.has(id)) console.log(`ONLY IN B: ${id}`)
console.log(`\n${table}: ${n} differing rows of ${ra.size}`)
