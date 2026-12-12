// PATT-024: compare candidate predicates. The whitelist approach dropped real
// executable shapes (identifier_usage, go_channel_operation, instanceof_check), so
// the honest rule must EXCLUDE only what the index POSITIVELY says is not executable,
// never DROP everything that lacks one of my chosen flags.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const seg = (s: string) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const names = (where: string) => new Set((db.prepare(`SELECT DISTINCT target_external e FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' ${where}`).all() as any[]).map(r => seg(r.e)))
const base = names("")
const variants: Array<[string, string]> = [
  ["A: exclude localBinding:true only", `AND (metadata IS NULL OR metadata NOT LIKE '%"localBinding":true%')`],
  ["B: A + exclude refused/unverified rows", `AND (metadata IS NULL OR metadata NOT LIKE '%"localBinding":true%') AND (metadata IS NULL OR metadata NOT LIKE '%refused%')`],
]
for (const [label, w] of variants) {
  const s = names(w)
  const dropped = [...base].filter(n => !s.has(n))
  console.log(`${label.padEnd(42)} keeps ${String(s.size).padStart(5)}/${base.size}  drops ${String(dropped.length).padStart(4)} (${(100*dropped.length/base.size).toFixed(1)}%)`)
  console.log(`    sample dropped: ${dropped.slice(0,10).join(", ")}`)
}
// How much of the ORIGINAL defect class does A actually address? Count rows that are
// localBinding AND whose target_external looks like prose (multi-word, spaces).
const proseRows: any[] = db.prepare(
  `SELECT target_external e FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' AND metadata LIKE '%"localBinding":true%' AND target_external LIKE '% %'`).all()
console.log(`\nlocalBinding rows whose name contains a SPACE (prose, not an identifier): ${proseRows.length}`)
console.log("  samples:", proseRows.slice(0,8).map(r => String(r.e).slice(0,40)).join(" | "))
