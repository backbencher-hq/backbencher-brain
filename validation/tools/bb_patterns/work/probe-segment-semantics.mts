// DECISIVE PROBE (PATT-001 compound semantics).
// Q1: in a `<callable>\0<binding>` row, is each segment a REFERENCE SITE or an ENCLOSING SCOPE?
// Q2: which segment names are actually DECLARATIONS that a "used name" could clear?
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")

const syms = db.prepare(`SELECT s.id, s.name, s.symbol_type FROM brain_symbol s WHERE s.project_id=?`).all(PROJ) as any[]
const allNames = new Set(syms.map((s:any)=>s.name))
const reportedNames = new Set(syms.filter((s:any)=>["function","method","class","interface","struct","enum"].includes(s.symbol_type)).map((s:any)=>s.name))

const rows = db.prepare(
  `SELECT r.source_symbol_id AS src, r.target_external AS ext, s.name AS sname
   FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'`
).all(PROJ, ...USAGE) as any[]

let segcount: Record<number,number> = {}
let firstIsSource=0, lastIsSource=0, midIsSource=0, total=0
let firstIsDecl=0, lastIsDecl=0, midIsDecl=0
let firstDeclAndLastDecl=0, lastNotDeclFirstDecl=0
const lastOnlyNames=new Set<string>(), allSegNames=new Set<string>(), firstOnlyNames=new Set<string>()
for (const r of rows) {
  total++
  const parts = String(r.ext).split("\u0000")
  segcount[parts.length]=(segcount[parts.length]||0)+1
  const first = parts[0], last = parts[parts.length-1]
  if (r.sname && first===r.sname) firstIsSource++
  if (r.sname && last===r.sname) lastIsSource++
  if (r.sname && parts.slice(1,-1).includes(r.sname)) midIsSource++
  if (allNames.has(first)) firstIsDecl++
  if (allNames.has(last)) lastIsDecl++
  if (parts.slice(1,-1).some((p:string)=>allNames.has(p)) ) midIsDecl++
  if (allNames.has(first)&&allNames.has(last)) firstDeclAndLastDecl++
  if (!allNames.has(last)&&allNames.has(first)) lastNotDeclFirstDecl++
  lastOnlyNames.add(last); firstOnlyNames.add(first)
  for (const p of parts) allSegNames.add(p)
}
console.log("compound clean rows:", total)
console.log("segment-count histogram:", JSON.stringify(segcount))
console.log()
console.log("--- Q1: is a segment the row's OWN SOURCE (i.e. enclosing scope)? ---")
console.log("FIRST == source name:", firstIsSource, `(${(firstIsSource/total*100).toFixed(1)}%)`)
console.log("LAST  == source name:", lastIsSource, `(${(lastIsSource/total*100).toFixed(1)}%)`)
console.log("MIDDLE == source name:", midIsSource)
console.log()
console.log("--- Q2: is a segment an indexed DECLARATION name? ---")
console.log("FIRST is a declaration:", firstIsDecl, `(${(firstIsDecl/total*100).toFixed(1)}%)`)
console.log("LAST  is a declaration:", lastIsDecl, `(${(lastIsDecl/total*100).toFixed(1)}%)`)
console.log("MID   is a declaration:", midIsDecl)
console.log("first decl AND last decl:", firstDeclAndLastDecl)
console.log("first decl but LAST NOT decl:", lastNotDeclFirstDecl)
console.log()
console.log("--- distinct names contributed to usedNames ---")
console.log("by LAST-only rule:", lastOnlyNames.size)
console.log("by FIRST-only rule:", firstOnlyNames.size)
console.log("by ALL-segments rule (the committed fix):", allSegNames.size)
