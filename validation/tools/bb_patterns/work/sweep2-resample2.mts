// Full cohort-2 check: of the dropped names that match a DECLARED symbol, how many
// become fully hidden (no surviving row at all)? Any non-zero answer is a real
// false-negative introduced by the exclusion.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const pid = process.argv[3]
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const seg = (s: string) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const rows = (w: string) => db.prepare(`SELECT DISTINCT target_external e, metadata m FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' ${w}`).all() as any[]
const all = rows("")
const kept = rows(`AND (metadata IS NULL OR metadata NOT LIKE '%"localBinding":true%')`)
const keptNames = new Set(kept.map(r => seg(r.e)))
const declared = new Set((db.prepare("SELECT DISTINCT name FROM brain_symbol WHERE project_id = ?").all(pid) as any[]).map(r => String(r.name)))
const before = new Set(all.map(r => seg(r.e)))
const dropped = [...before].filter(n => !keptNames.has(n))
const droppedDeclared = dropped.filter(n => declared.has(n))
const fullyHidden = droppedDeclared.filter(n => !keptNames.has(n))
console.log(`dropped names             : ${dropped.length}`)
console.log(`dropped AND declared      : ${droppedDeclared.length}`)
console.log(`dropped+declared FULLY hidden (no surviving row): ${fullyHidden.length}  <-- must be 0`)
console.log(`  ${fullyHidden.slice(0,20).join(", ") || "(none)"}`)
// What ARE the fully-hidden ones, if any? Show the rows that carry them.
for (const n of fullyHidden.slice(0, 5)) {
  const rs = all.filter(r => seg(r.e) === n)
  console.log(`\n  ${n}: ${rs.length} row(s), all localBinding. metadata sample:`)
  for (const r of rs.slice(0,2)) console.log(`     ${String(r.m).slice(0,170)}`)
}
