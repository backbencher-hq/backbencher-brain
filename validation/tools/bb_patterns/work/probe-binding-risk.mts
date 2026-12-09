// RISK TEST for the BINDING end (last segment). types.ts rules that a binding must not
// be reduced to a declaration name. If that ruling is right, declarations reached ONLY
// as a last segment are being cleared by a local read, and some of them are genuinely dead.
process.env.BB_NO_AUTO_REFRESH = "1"
import { writeFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const leafOf=(v:string)=>{const a=v.includes(":")?v.slice(v.lastIndexOf(":")+1):v;const d=a.lastIndexOf(".");return d>0?a.slice(d+1):a}
const decls = db.prepare(`SELECT name, COUNT(*) n FROM brain_symbol WHERE project_id=? GROUP BY name`).all(PROJ) as any[]
const unique = new Set(decls.filter((d:any)=>d.n===1).map((d:any)=>d.name))
const rows = db.prepare(
  `SELECT r.target_external ext FROM brain_relationship r
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred' GROUP BY r.target_external`
).all(PROJ, ...USAGE) as any[]
const lastNames=new Set<string>(), firstNames=new Set<string>()
for (const r of rows) { const p=String(r.ext).split("\u0000"); lastNames.add(leafOf(p[p.length-1])); firstNames.add(leafOf(p[0])) }
// declarations reachable ONLY through a BINDING end (never as a callable end)
const bindingOnly=[...unique].filter(n=>lastNames.has(n)&&!firstNames.has(n))
writeFileSync("validation/tools/bb_patterns/work/binding-only-names.json", JSON.stringify(bindingOnly))
console.log("unique declarations whose name appears as a BINDING end only:", bindingOnly.length)
console.log("sample:", bindingOnly.slice(0,15).join(", "))
