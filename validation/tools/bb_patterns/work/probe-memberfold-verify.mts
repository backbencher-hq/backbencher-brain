// Are the member edges EXTERNAL consumption or self-references?
// A class is genuinely used if some OTHER class/file calls its members.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
const cases = [
  ["DisputeCubit","lib/features/wallet/dispute/cubit/dispute_cubit.dart"],
  ["CategoryFilter","lib/ui/widgets/disc/discovery/category_filter.dart"],
  ["SessionOfflineBanner","lib/widgets/connections/session_offline_banner.dart"],
  ["SimilarityAnalyzer","tools/brain/similarity_analyzer.py"],
] as const
for (const [name, file] of cases) {
  const cls = db.prepare(`SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name=? AND f.relative_path=?`).get(PROJ,name,file) as any
  if (!cls) { console.log(name,"(class row not found)"); continue }
  const members = db.prepare(`SELECT r.target_symbol_id tgt FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type='contains' AND r.source_symbol_id=?`).all(PROJ,cls.id) as any[]
  let external=0, selfOnly=0
  const examples: string[] = []
  for (const m of members) {
    const users = db.prepare(`SELECT r.source_symbol_id src, s.name sname, f.relative_path sfile
      FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
      WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_symbol_id=? AND r.source_symbol_id <> ? LIMIT 3`).all(PROJ,...USAGE,m.tgt,cls.id) as any[]
    if (!users.length) continue
    // is the user a DIFFERENT file or a different symbol?
    const ext = users.filter((u:any)=>u.sfile!==file)
    if (ext.length) { external++; if (examples.length<3) examples.push(`${u2s(ext[0])}`) } else selfOnly++
  }
  function u2s(u:any){ return `${u.sfile}:${u.sname}` }
  console.log(`${name.padEnd(22)} members=${String(members.length).padStart(3)} usedByOTHERfile=${String(external).padStart(3)} usedOnlySameFile=${selfOnly}`)
  for (const e of examples) console.log(`     consumer: ${e}`)
}
