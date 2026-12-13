// The cascade fires on `get` (member:30, rangeFolded:1). Verify a member row is
// NEVER reported as if the OWNER itself were called.
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
const ROOT=process.cwd(); const CORPUS="<corpus-root>/bettercap"
function call(s:string){return JSON.parse(execFileSync("node",["bin/bb","tool","bb_impact","--dir",CORPUS,"--args",JSON.stringify({symbol:s})],
 {cwd:ROOT,env:{...process.env,BB_NO_AUTO_REFRESH:"1",BB_DATA_DIR:".bbdata-readonly"},maxBuffer:64*1024*1024,encoding:"utf8"}))}
const rows:any[]=[]
for (const sym of ["get","String","New"]) {
  const p=call(sym); if(p?.isError) continue
  const c=p.summary.cascade
  const byVia:Record<string,number>={}; for(const d of p.data.impact) byVia[d.via]=(byVia[d.via]??0)+1
  const memberRows=p.data.impact.filter((d:any)=>d.via==="member"||d.via==="range-folded")
  const unlabelled=memberRows.filter((d:any)=>!d.viaMember)
  console.log(`${sym.padEnd(8)} cascade=${JSON.stringify(c)} byVia=${JSON.stringify(byVia)}`)
  console.log(`   memberRows=${memberRows.length} unlabelled(viaMember missing)=${unlabelled.length}`)
  // W20 invariant: shownCount must equal exact+member+rangeFolded
  const sum=(c?.exact??0)+(c?.member??0)+(c?.rangeFolded??0)
  console.log(`   cascade sum=${sum} vs shownCount=${p.summary.shownCount} -> ${sum===p.summary.shownCount?"RECONCILES":"MISMATCH"}`)
  for(const m of memberRows.slice(0,4)) console.log(`     ${m.name} via=${m.via} viaMember=${JSON.stringify(m.viaMember)} tracedAt=${JSON.stringify(m.callSite)}`)
  rows.push({symbol:sym,cascade:c,byVia,memberRows:memberRows.length,unlabelled:unlabelled.length,sum,shown:p.summary.shownCount,
    samples:memberRows.slice(0,6).map((m:any)=>({name:m.name,via:m.via,viaMember:m.viaMember,callSite:m.callSite}))})
}
writeFileSync(join(ROOT,"validation/tools/bb_impact/evidence/IMP-023-cascade.json"),JSON.stringify({corpus:CORPUS,rows},null,2))
