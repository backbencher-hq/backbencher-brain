// The exclusion REMOVES clears, so the census GROWS (4384 -> 4474). The risk is
// therefore false POSITIVES, not hidden consumers. Sample the newly-reported ones and
// check whether they are vendor/minified noise or plausible product code.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const pid = process.argv[3]
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const REPORTED = ["function","method","class","interface","struct","enum"]
const seg = (s: string) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const rows = (w: string) => db.prepare(`SELECT DISTINCT target_external e FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' ${w}`).all() as any[]
const before = new Set(rows("").map(r => seg(r.e)))
const kept = new Set(rows(`AND (metadata IS NULL OR metadata NOT LIKE '%"localBinding":true%')`).map(r => seg(r.e)))
const counts = new Map<string,number>()
for (const r of db.prepare(`SELECT name, COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN (${REPORTED.map(()=>"?").join(",")}) GROUP BY name`).all(pid, ...REPORTED) as any[])
  counts.set(String(r.name), Number(r.c))
const hiddenUnique = new Set([...before].filter(n => !kept.has(n) && counts.get(n) === 1))
const syms = db.prepare(`SELECT s.name, s.symbol_type t, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN (${REPORTED.map(()=>"?").join(",")})`).all(pid, ...REPORTED) as any[]
const newly = syms.filter(r => hiddenUnique.has(String(r.name)))
console.log(`unique-in-scope declarations that STOPPED clearing: ${newly.length}`)
const byDir = new Map<string, number>()
for (const r of newly) { const p = String(r.p); const top = p.includes("/") ? p.slice(0, p.indexOf("/")) : "(root)"; byDir.set(top, (byDir.get(top) ?? 0) + 1) }
console.log("by top-level directory:")
for (const [d, c] of [...byDir.entries()].sort((a,b)=>b[1]-a[1])) console.log(`  ${d.padEnd(20)} ${c}`)
console.log("\nsample:")
for (const r of newly.slice(0, 15)) console.log(`  ${String(r.t).padEnd(9)} ${r.name}  @ ${r.p}`)
