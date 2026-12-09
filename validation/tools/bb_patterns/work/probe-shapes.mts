// Classify every distinct compound target_external into its SHAPE, with relationship type
// and producing language. The fix treats them all identically; are they all the same thing?
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const rows = db.prepare(
  `SELECT r.target_external AS ext, r.relationship_type AS rt, COUNT(*) AS n,
          GROUP_CONCAT(DISTINCT s.symbol_type) AS stypes
   FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'
   GROUP BY r.target_external, r.relationship_type`
).all(PROJ, ...USAGE) as any[]

const shapes = new Map<string, {n:number, rts:Set<string>, samples:string[]}>()
const classify = (ext: string) => {
  const parts = ext.split("\u0000")
  if (parts.length !== 2) return `segs=${parts.length}`
  const last = parts[1]
  if (last.endsWith(":*")) return "modulePath:* (module-dep)"
  if (/^[A-Za-z0-9_$]+$/.test(last)) return "plain-identifier binding"
  if (/[./]/.test(last)) return "dotted/path binding"
  return "other: " + last.slice(0,40)
}
for (const r of rows) {
  const k = classify(r.ext)
  if (!shapes.has(k)) shapes.set(k, {n:0, rts:new Set(), samples:[]})
  const s = shapes.get(k)!
  s.n += r.n; s.rts.add(r.rt)
  if (s.samples.length < 4) s.samples.push(r.ext.replace(/\u0000/g,"<NUL>"))
}
console.log("=== compound CLEAN row shapes (distinct target_external x rel-type) ===")
for (const [k,v] of [...shapes].sort((a,b)=>b[1].n-a[1].n)) {
  console.log(`\n[${k}]  rows=${v.n}  relTypes=${[...v.rts].join(",")}`)
  for (const s of v.samples) console.log("    ", s.slice(0,110))
}
