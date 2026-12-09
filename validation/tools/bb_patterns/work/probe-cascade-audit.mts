// Does the owner cascade OVER-clear? For every class it removed, find the member whose
// usage cleared it and check whether that usage edge comes from ANOTHER file.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync, writeFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
const base = JSON.parse(readFileSync("validation/tools/bb_patterns/work/census-corrected.json","utf8")).findings
const casc = new Set(JSON.parse(readFileSync("validation/tools/bb_patterns/work/census-ownercascade2.json","utf8")).findings.map((f:any)=>`${f.file}:${f.line}:${f.symbol}`))
const removed = base.filter((f:any)=>f.rule==="orphaned_class" && !casc.has(`${f.file}:${f.line}:${f.symbol}`))
console.log("classes the cascade removed:", removed.length)
const sym = db.prepare(`SELECT s.id, f.relative_path fpath FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name=? AND f.relative_path=?`)
const kids = db.prepare(`SELECT r.target_symbol_id t FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type='contains' AND r.source_symbol_id=?`)
const extUsers = db.prepare(`SELECT s.name sname, f.relative_path sfile FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_symbol_id=? AND f.relative_path <> ? LIMIT 3`)
const anyUsers = db.prepare(`SELECT s.name sname, f.relative_path sfile FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_symbol_id=? LIMIT 3`)
let external=0, sameFileOnly=0
const suspicious: any[]=[]
for (const c of removed) {
  const d = sym.get(PROJ, c.symbol, c.file) as any
  if (!d) continue
  let hasExternal=false, anyUser:any=null
  for (const k of kids.all(PROJ,d.id) as any[]) {
    const eu = extUsers.all(PROJ,...USAGE,k.t,d.fpath) as any[]
    if (eu.length) { hasExternal=true; break }
    if (!anyUser) { const au = anyUsers.all(PROJ,...USAGE,k.t) as any[]; if (au.length) anyUser=au[0] }
  }
  if (hasExternal) external++
  else { sameFileOnly++; if (suspicious.length<12) suspicious.push({symbol:c.symbol,file:c.file,user:anyUser}) }
}
console.log(`  cleared by EXTERNAL member usage (correct)     : ${external}`)
console.log(`  cleared by SAME-FILE-ONLY member usage (risky) : ${sameFileOnly}`)
writeFileSync("validation/tools/bb_patterns/work/cascade-audit.json", JSON.stringify({removed:removed.length, external, sameFileOnly, suspicious},null,1))
for (const s of suspicious) console.log("   risky:", s.symbol, "@", s.file, "| user:", s.user?`${s.user.sfile}:${s.user.sname}`:"(none)")
