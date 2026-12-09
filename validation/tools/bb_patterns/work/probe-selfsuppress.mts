// THE DECISIVE PROBE for the compound question.
// Hypothesis: adding the FIRST segment does not record a CONSUMER — it records the
// candidate ITSELF. `<ownCallable>\0<localRead>` therefore clears the callable that
// emitted the row, which is exactly why the disputed set is framework entry points:
// a page component that reads one local variable marks itself "used".
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const disputed = JSON.parse(readFileSync("validation/tools/bb_patterns/work/disputed-firstseg.json", "utf8"))

// For each disputed candidate: is there a compound row whose FIRST segment is the
// candidate's OWN name, sourced from the candidate itself?  (= self-suppression)
const q = db.prepare(
  `SELECT r.relationship_type rt, r.target_external ext, s.name sname, s.id sid
   FROM brain_relationship r JOIN brain_symbol s ON s.id = r.source_symbol_id
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND s.name = ?
   LIMIT 8`
)
let selfCleared = 0, otherCleared = 0, none = 0
const rows: any[] = []
for (const c of disputed) {
  const name = c.symbol
  if (!name) continue
  const hits = q.all(PROJ, ...USAGE, name) as any[]
  // A row whose first segment IS the name, whose SOURCE is that same symbol => self-suppression
  const selfRows = hits.filter((h: any) => h.ext.split("\u0000")[0] === name && h.sname === name)
  const otherRows = hits.filter((h: any) => h.ext.split("\u0000")[0] === name && h.sname !== name)
  if (selfRows.length) { selfCleared++; if (rows.length < 20) rows.push({ name, kind: "SELF", rt: selfRows[0].rt, ext: selfRows[0].ext.replace(/\u0000/g,"<NUL>"), file: c.file, line: c.line }) }
  else if (otherRows.length) { otherCleared++; if (rows.length < 20) rows.push({ name, kind: "OTHER-SRC", rt: otherRows[0].rt, ext: otherRows[0].ext.replace(/\u0000/g,"<NUL>"), file: c.file, line: c.line }) }
  else none++
}
console.log("disputed candidates:", disputed.length)
console.log("cleared ONLY by their OWN row (self-suppression, NOT a reference):", selfCleared)
console.log("cleared by another symbol's row whose first segment equals the name:", otherCleared)
console.log("no first-segment row found for the name:", none)
console.log()
for (const r of rows) console.log(r.kind.padEnd(10), r.rt.padEnd(9), r.name.padEnd(30), r.ext.slice(0,60))
