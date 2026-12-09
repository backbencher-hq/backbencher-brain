// Is a per-candidate probe cheaper than the whole-table aggregate? And how many
// symbols even reach the usage test after the cheap suppressions?
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const CLEAN = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 0 WHEN r.evidence_class = 'inferred' THEN 0 WHEN r.confidence < @minConf THEN 0 ELSE 1 END) = 1`
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const T: Array<[string,number,string]> = []
const t = (l:string,n:string,fn:()=>any)=>{const t0=performance.now();const r=fn();T.push([l,performance.now()-t0,n]);return r}

const files = db.prepare("SELECT id, relative_path AS relativePath, language, line_count AS lineCount FROM brain_file WHERE project_id = ?").all(projectId) as any[]
const fileById = new Map(files.map((f:any)=>[f.id,f]))
const syms = db.prepare("SELECT s.id,s.name,s.symbol_type AS st,s.file_id AS fid FROM brain_symbol s WHERE s.project_id=? AND s.symbol_type IN ('function','method','class','interface','struct','enum')").all(projectId) as any[]
console.log("reported symbols:", syms.length)

// Replicate the engine's cheap suppressions using the SAME predicates it uses.
const { AnalysisExclusions, isNonCodeLanguage } = await import("<corpus-root>/mcp/backbencher-brain/src/ast/analysis-exclusions")
const ENTRY = new Set(["main","__main__","start","run","init","setup","handler","default"])
const ENTRY_SUF = ["Handler","Controller","Middleware","Route","Routes","Command","Plugin"]
let nNonCode=0,nTest=0,nNoise=0,nNoiseName=0,nEntry=0
const eligible: any[] = []
for (const s of syms) {
  const f = fileById.get(s.fid) as any
  if (!f) continue
  if (AnalysisExclusions.isTestPath(f.relativePath)) { nTest++; continue }
  if (AnalysisExclusions.isHardNoisePath(f.relativePath)) { nNoise++; continue }
  if (AnalysisExclusions.isNoiseSymbolName(s.name)) { nNoiseName++; continue }
  if (ENTRY.has(s.name) || ENTRY_SUF.some((x)=>s.name.endsWith(x))) { nEntry++; continue }
  if (isNonCodeLanguage(f.language)) { nNonCode++; continue }
  eligible.push(s)
}
console.log({ nTest, nNoise, nNoiseName, nEntry, nNonCode, eligible: eligible.length, eligibilityRatio: +(eligible.length/syms.length*100).toFixed(1)+"%" })

const probe = db.prepare(`SELECT MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used FROM brain_relationship r WHERE r.project_id=@projectId AND r.target_symbol_id=@tid`)
const BIND = { projectId, minConf: 0.7 }
const res = t("probe-eligible-for-used", `for ${eligible.length} eligible ids`, () => { let u=0; for (const s of eligible) { const r:any = probe.get({...BIND, tid:s.id}); if (r?.used) u++ } return u })
console.log("used among eligible:", res)
// all-probe (no eligibility filter) for contrast
t("probe-all-for-used", `for ${syms.length} ids`, () => { let u=0; for (const s of syms) { const r:any = probe.get({...BIND, tid:s.id}); if (r?.used) u++ } return u })
T.sort((a,b)=>b[1]-a[1]); for (const [l,ms,n] of T) console.log(`${ms.toFixed(0).padStart(8)} ms  ${l.padEnd(26)} ${n}`)
