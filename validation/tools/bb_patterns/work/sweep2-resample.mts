// SECOND SWEEP item 3: the PATT-012 exclusion drops rows carrying localBinding:true.
// Verify none of the DROPPED names is a real declaration of interest.
//
// Cohort 2, deliberately different from the first sample: this one looks at the
// dropped names that MATCH A DECLARED SYMBOL in the project. If the exclusion were
// hiding a real consumer, the damage would show up exactly there — a name that names
// a project declaration and was thrown away.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const pid = process.argv[3]
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const seg = (s: string) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const names = (w: string) => new Set((db.prepare(`SELECT DISTINCT target_external e FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' ${w}`).all() as any[]).map(r => seg(r.e)))
const before = names("")
const after = names(`AND (metadata IS NULL OR metadata NOT LIKE '%"localBinding":true%')`)
const dropped = [...before].filter(n => !after.has(n))
// COHORT 2: which dropped names are ALSO a declared symbol name in this project?
const declared = new Set((db.prepare("SELECT DISTINCT name FROM brain_symbol WHERE project_id = ?").all(pid) as any[]).map(r => String(r.name)))
const droppedAndDeclared = dropped.filter(n => declared.has(n))
console.log(`names cleared before      : ${before.size}`)
console.log(`names cleared after       : ${after.size}`)
console.log(`dropped                   : ${dropped.length} (${(100*dropped.length/before.size).toFixed(1)}%)`)
console.log(`dropped AND declared      : ${droppedAndDeclared.length}  <-- the only ones that could hide a real consumer`)
console.log(`sample dropped+declared   : ${droppedAndDeclared.slice(0, 25).join(", ")}`)
// Per name, how many rows carry it, and do ANY of them lack localBinding?
let anyExecutableRow = 0
const examples: string[] = []
for (const n of droppedAndDeclared.slice(0, 400)) {
  const rows = db.prepare(`SELECT metadata m FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' AND (target_external = ? OR target_external LIKE ?)`).all(n, "%\u0000" + n) as any[]
  const hasExec = rows.some(r => { try { const o = JSON.parse(r.m); return o.localBinding !== true } catch { return true } })
  if (hasExec) { anyExecutableRow++; if (examples.length < 10) examples.push(n) }
}
console.log(`\nof ${Math.min(400, droppedAndDeclared.length)} sampled dropped+declared names, ${anyExecutableRow} ALSO have a non-localBinding row (so they still clear):`)
console.log(`  ${examples.join(", ") || "(none)"}`)
