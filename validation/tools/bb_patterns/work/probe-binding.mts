// Is the LAST segment (the binding) ever a symbol that is genuinely referenced?
// Cross: for every compound clean row, does the LAST segment name a declaration?
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const syms = db.prepare(`SELECT s.id, s.name, f.relative_path FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN ('function','method','class','interface','struct','enum')`).all(PROJ) as any[]
const declNames = new Set(syms.map((s: any) => s.name))
const rows = db.prepare(
  `SELECT r.source_symbol_id AS src, r.target_external AS ext FROM brain_relationship r
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'`
).all(PROJ, ...USAGE) as any[]
const firstHits = new Set<string>(), lastHits = new Set<string>()
let rowsWhoseLastIsADeclaration = 0
for (const r of rows) {
  const parts = r.ext.split("\u0000")
  const first = parts[0], last = parts[parts.length - 1]
  if (declNames.has(first)) firstHits.add(first)
  if (declNames.has(last)) { lastHits.add(last); rowsWhoseLastIsADeclaration++ }
}
console.log("compound clean rows:", rows.length)
console.log("distinct declarations named by a FIRST segment:", firstHits.size)
console.log("distinct declarations named by a LAST  segment:", lastHits.size)
console.log("rows whose LAST segment is an indexed declaration:", rowsWhoseLastIsADeclaration)
const census = JSON.parse(readFileSync("cleared177.json", "utf8"))
const names = new Set(census.map((c: any) => c.symbol))
const viaLast = [...names].filter((n: any) => lastHits.has(n)).length
const viaFirst = [...names].filter((n: any) => firstHits.has(n)).length
console.log()
console.log("of the 177 the fix cleared:")
console.log("  would be cleared by the LAST segment rule:", viaLast)
console.log("  only by the FIRST segment rule (the OVER-CLEAR):", [...names].filter((n: any) => !lastHits.has(n) && firstHits.has(n)).length)
