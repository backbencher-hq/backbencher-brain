// Verify the 167 names a NUL-aware name channel would newly clear: for each, is the
// name a REAL identifier (word-boundary) in an executable line of another file?
import { readFileSync, existsSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const rows = db.prepare(
  `SELECT DISTINCT r.target_external AS ext FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type IN (${types}) ` +
  `AND r.target_external IS NOT NULL AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'`
).all(PROJ, ...USAGE) as Array<{ ext: string }>
const leaf = (v: string) => { const a = v.includes(":") ? v.slice(v.lastIndexOf(":") + 1) : v; const d = a.lastIndexOf("."); return d > 0 ? a.slice(d + 1) : a }
const cur = new Set<string>(); for (const r of rows) cur.add(leaf(r.ext))
const seg = new Set<string>(); for (const r of rows) for (const p of r.ext.split("\u0000")) { const n = leaf(p); if (n) seg.add(n) }
const census = JSON.parse(readFileSync("validation/tools/bb_patterns/work/audit-census-live.json", "utf8"))
const findings = (census.findings as any[]).filter((f) => f.symbol)
const counts = new Map<string, number>(); for (const f of findings) counts.set(f.symbol, (counts.get(f.symbol) ?? 0) + 1)
const newly: string[] = []
for (const f of findings) { if ((counts.get(f.symbol) ?? 0) > 1) continue; if (!cur.has(f.symbol) && seg.has(f.symbol)) newly.push(f.symbol) }
const uniq = [...new Set(newly)]
console.log("newly cleared names:", uniq.length)

// For each, find a real word-boundary executable mention, using the census FILES as scope
const ROOT = "<corpus-root>/SampleApp/"
const cache = new Map<string, string[] | null>()
const linesOf = (rel: string) => { if (cache.has(rel)) return cache.get(rel)!; const p = ROOT + rel; let v: string[] | null = null; if (existsSync(p)) { try { v = readFileSync(p, "utf8").split("\n") } catch { v = null } } cache.set(rel, v); return v }
const allFiles = [...new Set(findings.map((f) => f.file))]
const word = (name: string, line: string) => new RegExp(`(^|[^A-Za-z0-9_$])${name.replace(/[$]/g, "\\$")}([^A-Za-z0-9_$]|$)`).test(line)
let real = 0, noEvidence = 0
const noEv: string[] = []
for (const n of uniq) {
  let found = false
  for (const rel of allFiles) {
    const t = linesOf(rel); if (!t) continue
    for (const raw of t) {
      const s = raw.trim()
      if (s.startsWith("//") || s.startsWith("#") || s.startsWith("*") || s.startsWith("///")) continue
      if (word(n, raw)) { found = true; break }
    }
    if (found) break
  }
  if (found) real++; else { noEvidence++; noEv.push(n) }
}
console.log("with a real word-boundary executable mention:", real)
console.log("WRONG clears (no such mention found):", noEvidence, JSON.stringify(noEv.slice(0, 20)))
