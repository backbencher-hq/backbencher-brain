// The name channel clears ONLY when a name is declared exactly once in the REPORTING
// scope (REPORTED_SYMBOL_TYPES: function, method, class, interface, struct, enum).
// So the question is not "how many declared names are hidden" but "how many names that
// are UNIQUE in the reporting scope are hidden" — only those could have cleared a
// candidate, and only those are a real false-negative risk.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const pid = process.argv[3]
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const REPORTED = ["function","method","class","interface","struct","enum"]
const seg = (s: string) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const rows = (w: string) => db.prepare(`SELECT DISTINCT target_external e FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' ${w}`).all() as any[]
const before = new Set(rows("").map(r => seg(r.e)))
const kept = new Set(rows(`AND (metadata IS NULL OR metadata NOT LIKE '%"localBinding":true%')`).map(r => seg(r.e)))
// Reporting-scope declaration counts, exactly as the engine computes ambiguity.
const counts = new Map<string, number>()
for (const r of db.prepare(`SELECT name, COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN (${REPORTED.map(()=>"?").join(",")}) GROUP BY name`).all(pid, ...REPORTED) as any[])
  counts.set(String(r.name), Number(r.c))
let uniqueHidden = 0
const examples: string[] = []
for (const n of before) {
  if (kept.has(n)) continue              // still clears
  if (counts.get(n) !== 1) continue      // not unique -> name channel never cleared it
  uniqueHidden++
  if (examples.length < 20) examples.push(n)
}
console.log(`names cleared BEFORE            : ${before.size}`)
console.log(`names cleared AFTER             : ${kept.size}`)
console.log(`UNIQUE-in-scope names that are now fully hidden: ${uniqueHidden}`)
console.log(`  examples: ${examples.join(", ") || "(none)"}`)
console.log(`\nCOHORT 2 VERDICT: ${uniqueHidden} real false-negative candidate(s) introduced by the exclusion.`)
