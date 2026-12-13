// Of the 483 declared names the exclusion fully hides, what KIND of symbol is each?
// A hidden `function`/`class` would be a real false-negative. A hidden local variable
// that happens to share a name with something is noise — but we must MEASURE which.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const pid = process.argv[3]
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const seg = (s: string) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const rows = (w: string) => db.prepare(`SELECT DISTINCT target_external e FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' ${w}`).all() as any[]
const before = new Set(rows("").map(r => seg(r.e)))
const kept = new Set(rows(`AND (metadata IS NULL OR metadata NOT LIKE '%"localBinding":true%')`).map(r => seg(r.e)))
const symRows = db.prepare("SELECT name, symbol_type t, COUNT(*) c FROM brain_symbol WHERE project_id = ? GROUP BY name, symbol_type").all(pid) as any[]
const kinds = new Map<string, string[]>()
for (const r of symRows) { const n = String(r.name); if (before.has(n) && !kept.has(n)) { const a = kinds.get(String(r.t)) ?? []; a.push(n); kinds.set(String(r.t), a) } }
console.log("declared names FULLY hidden by the exclusion, by symbol kind:")
let total = 0
for (const [k, v] of [...kinds.entries()].sort((a,b)=>b[1].length-a[1].length)) { total += v.length; console.log(`  ${k.padEnd(12)} ${String(v.length).padStart(4)}   e.g. ${v.slice(0,6).join(", ")}`) }
console.log(`  TOTAL        ${total}`)
const REPORTED = new Set(["function","method","class","interface","struct","enum"])
console.log("\nof those, kinds the orphan engine REPORTS (a hidden one = real false negative):")
for (const [k, v] of kinds.entries()) if (REPORTED.has(k)) console.log(`  ${k}: ${v.length}  e.g. ${v.slice(0,10).join(", ")}`)
