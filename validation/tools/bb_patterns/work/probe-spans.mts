process.env.BB_NO_AUTO_REFRESH = "1"
import { writeFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const TYPES = ["function","method","class","interface","struct","enum"]
const rows = db.prepare(
  `SELECT s.id AS id, s.name AS name, s.line_start AS ls, s.line_end AS le, f.relative_path AS file
   FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
   WHERE s.project_id = ? AND s.symbol_type IN (${TYPES.map(()=>"?").join(",")})`
).all(PROJ, ...TYPES) as any[]
const map: Record<string, { ls: number; le: number }> = {}
for (const r of rows) map[`${r.file}:${r.name}:${r.ls}`] = { ls: r.ls, le: r.le }
writeFileSync("validation/tools/bb_patterns/work/audit-spans.json", JSON.stringify(map))
console.log("spans:", Object.keys(map).length)
