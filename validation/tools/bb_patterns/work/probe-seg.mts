// Measure: how many candidates would the NAME channel clear if it split on the NUL
// separator this index actually uses for compound reference chains?
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const rows = db.prepare(
  `SELECT DISTINCT r.target_external AS ext FROM brain_relationship r ` +
  `WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_external IS NOT NULL ` +
  `AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'`
).all(PROJ, ...USAGE) as Array<{ ext: string }>

const leaf = (v: string) => { const a = v.includes(":") ? v.slice(v.lastIndexOf(":") + 1) : v; const d = a.lastIndexOf("."); return d > 0 ? a.slice(d + 1) : a }
const cur = new Set<string>()
for (const r of rows) cur.add(leaf(r.ext))
// proposed: every NUL-separated segment, each reduced by the SAME leaf rule
const seg = new Set<string>()
for (const r of rows) for (const part of r.ext.split("\u0000")) { const n = leaf(part); if (n) seg.add(n) }

const census = JSON.parse(readFileSync("validation/tools/bb_patterns/work/audit-census-live.json", "utf8"))
const findings = (census.findings as any[]).filter((f) => f.symbol)
const counts = new Map<string, number>()
for (const f of findings) counts.set(f.symbol, (counts.get(f.symbol) ?? 0) + 1)
let clearedNow = 0, clearedProposed = 0, ambiguous = 0
const newly: string[] = []
for (const f of findings) {
  const amb = (counts.get(f.symbol) ?? 0) > 1
  if (amb) { ambiguous++; continue }
  const a = cur.has(f.symbol)
  const b = seg.has(f.symbol)
  if (a) clearedNow++
  if (b) { clearedProposed++; if (!a) newly.push(f.symbol) }
}
console.log("symbol candidates:", findings.length)
console.log("ambiguous (cannot be name-cleared):", ambiguous)
console.log("cleared by CURRENT name channel:", clearedNow)
console.log("cleared by NUL-AWARE name channel:", clearedProposed)
console.log("NEWLY cleared (delta):", clearedProposed - clearedNow)
console.log("distinct newly-cleared names:", new Set(newly).size)
console.log("sample:", JSON.stringify([...new Set(newly)].slice(0, 25)))
