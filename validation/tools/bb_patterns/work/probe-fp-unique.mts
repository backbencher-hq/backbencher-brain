// PRECISION REFINEMENT. The oracle matches a name anywhere in the repo, so a hit may be a
// DIFFERENT declaration that happens to share the name. A name the index declares ONCE is
// unambiguous: a cross-file mention of it is a real reference the index failed to record.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync, writeFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const audit = JSON.parse(readFileSync("validation/tools/bb_patterns/work/precision-audit.json","utf8"))
const counts = new Map<string, number>()
for (const r of db.prepare(`SELECT name, COUNT(*) n FROM brain_symbol WHERE project_id=? GROUP BY name`).all(PROJ) as any[])
  counts.set(r.name, r.n)
let unique=0, ambiguous=0
const out: any[] = []
for (const a of audit) {
  if (a.verdict!=="FALSE-POSITIVE") { out.push(a); continue }
  const n = counts.get(a.symbol) ?? 0
  out.push({ ...a, declCopies: n, fpClass: n===1 ? "missed-reference-unique-name" : "name-collision-or-ambiguous" })
  if (n===1) unique++; else ambiguous++
}
console.log(`FALSE-POSITIVE ${unique+ambiguous}: unique-declaration names ${unique}, ambiguous ${ambiguous}`)
const tall: Record<string,number> = {}
for (const o of out) if (o.fpClass) tall[o.fpClass]=(tall[o.fpClass]||0)+1
console.log(JSON.stringify(tall,null,1))
writeFileSync("validation/tools/bb_patterns/work/precision-audit-classified.json", JSON.stringify(out,null,1))
const uniqExamples = out.filter((o:any)=>o.fpClass==="missed-reference-unique-name").slice(0,10)
console.log("\nmissed-reference (unique name) examples:")
for (const e of uniqExamples) console.log("  ", e.symbol, "@", e.file+":"+e.line, "-> used", e.site.file+":"+e.site.line)
