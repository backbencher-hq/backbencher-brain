// THE SECOND HALF of the semantics question.
// BINDING_SEP exists because a LOCAL read must not bind to a declaration of the same
// name (see types.ts: "a bare local name is indistinguishable from a declaration's name").
// The fix reduces each segment to its leaf and adds it to `usedNames`, so:
//   <callable>\0<localName>  =>  usedNames gains `localName`
// If `localName` is ALSO the name of an indexed declaration, that declaration is now
// cleared by a row that is NOT evidence about it. Measure how often that happens.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")

// every declaration name -> how many distinct symbols carry it
const decls = db.prepare(`SELECT s.name AS name, COUNT(*) AS n FROM brain_symbol s WHERE s.project_id=? GROUP BY s.name`).all(PROJ) as any[]
const declNames = new Set(decls.map((d:any)=>d.name))
const uniqueNames = new Set(decls.filter((d:any)=>d.n===1).map((d:any)=>d.name))

const rows = db.prepare(
  `SELECT r.target_external AS ext, r.source_symbol_id AS src, s.name AS sname
   FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id=r.source_symbol_id
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'`
).all(PROJ, ...USAGE) as any[]

let rowsLastIsDecl=0, rowsLastUniqueDecl=0, lastDistinctDecl=new Set<string>()
let selfRows=0
for (const r of rows) {
  const parts = String(r.ext).split("\u0000")
  const last = parts[parts.length-1]
  const first = parts[0]
  if (declNames.has(last)) { rowsLastIsDecl++ }
  if (uniqueNames.has(last)) { rowsLastUniqueDecl++; lastDistinctDecl.add(last) }
  // self-suppression count: the FIRST segment names the row's own source
  if (r.sname && first === r.sname) selfRows++
}
console.log("compound clean rows:", rows.length)
console.log()
console.log("LAST segment names an indexed declaration :", rowsLastIsDecl)
console.log("LAST segment names a UNIQUE declaration   :", rowsLastUniqueDecl, `(${(rowsLastUniqueDecl/rows.length*100).toFixed(1)}%)`)
console.log("distinct unique-declaration names gained  :", lastDistinctDecl.size)
console.log()
console.log("FIRST segment == the row's own source (SELF):", selfRows, `(${(selfRows/rows.length*100).toFixed(1)}%)`)
console.log()
console.log("=> the LAST segment is a local BINDING; when its name coincides with a unique")
console.log("   declaration it clears that declaration with no evidence about it.")
