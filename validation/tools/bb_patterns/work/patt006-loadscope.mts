// PATT-006: is the symbol universe loaded for ambiguity the REPORTING scope, or all symbols?
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const pid = process.argv[3]
const types = ["function","method","class","interface","struct","enum"]
const all: any = db.prepare("SELECT COUNT(*) c FROM brain_symbol WHERE project_id = ?").get(pid)
const rep: any = db.prepare(`SELECT COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.symbol_type IN (${types.map(()=>"?").join(",")})`).get(pid, ...types)
const t1 = performance.now()
const rows: any[] = db.prepare(`SELECT s.id, s.name FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.symbol_type IN (${types.map(()=>"?").join(",")})`).all(pid, ...types)
const loadMs = performance.now() - t1
const nameCounts = new Map<string, number>()
for (const r of rows) nameCounts.set(r.name, (nameCounts.get(r.name) ?? 0) + 1)
let amb = 0
for (const [, c] of nameCounts) if (c > 1) amb++
console.log(`symbols in project      ${all.c}`)
console.log(`reporting-scope symbols ${rep.c}  (${(100*rep.c/all.c).toFixed(1)}% of project)`)
console.log(`loaded into JS          ${rows.length}  in ${loadMs.toFixed(0)}ms`)
console.log(`ambiguous names         ${amb}`)
console.log(`ratio loaded/ambiguous-consumed = ${(rows.length/rows.length).toFixed(2)} (same set by construction)`)
