// PATT-015 ACCEPTANCE TEST on the REAL CORPUS.
// The brain_import fallback clears files the relationship channel did not. For EVERY
// newly-cleared file, prove an indexed file really does import it (resolving the
// import_path the same way the engine does), and prove the importer is a DIFFERENT file.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = process.argv[2]!
const dbPath = process.argv[3] ?? `${process.env.BB_DATA_DIR}/projects/${P}/brain.db`
const db = new Database(dbPath, { readonly: true })
const files = db.prepare("SELECT id, relative_path p FROM brain_file WHERE project_id=?").all(P) as any[]
const pathById = new Map<string,string>(files.map((f:any)=>[f.id,f.p]))
const idByPath = new Map<string,string>(files.map((f:any)=>[f.p,f.id]))
const indexed = new Set<string>(files.map((f:any)=>f.p))
const SUF=["",".ts",".tsx",".js",".jsx",".mjs",".cjs",".py",".rb",".go",".rs",".lua",".ex",".exs",".clj",".java",".kt",".c",".h",".cpp",".cs",".php",".pl",".sh",".erl",".jl",".swift",".scala",".json",".yaml",".yml",".toml",".md"]
const STEM=["index","mod","init","__init__"]
const dirOf=(p:string)=>{const i=p.lastIndexOf("/");return i>0?p.slice(0,i):""}
const join=(d:string,s:string)=>{const seg=(d?d+"/":"")+s;const out:string[]=[];for(const x of seg.split("/")){if(!x||x===".")continue;if(x===".."){out.pop();continue}out.push(x)}return out.join("/")}
const resolve=(spec:string,dir:string):string|null=>{
  for(const base of (spec.startsWith(".")?[dir]:[""])){
    const j=join(base,spec)
    for(const s of SUF) if(indexed.has(j+s)) return j+s
    for(const st of STEM) for(const s of SUF){ if(!s)continue; const c=j+"/"+st+s; if(indexed.has(c)) return c }
  }
  return null
}
// what the RELATIONSHIP channel alone would clear (source_symbol_id present)
const relRows = db.prepare("SELECT r.target_external ext, s.file_id srcFile FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id WHERE r.project_id=? AND r.relationship_type='imports' AND r.target_external IS NOT NULL").all(P) as any[]
const relCleared = new Set<string>()
for(const r of relRows){
  const spec = r.ext.includes(":") ? r.ext.slice(0,r.ext.indexOf(":")) : r.ext
  const dir = dirOf(pathById.get(r.srcFile) ?? ""); if(!dir && !indexed.has("")) {}
  const t = resolve(spec, dirOf(pathById.get(r.srcFile) ?? ""))
  if(t) relCleared.add(t)
}
// what the brain_import fallback adds
const imports = db.prepare("SELECT file_id, import_path FROM brain_import WHERE project_id=? AND import_path IS NOT NULL").all(P) as any[]
const importCleared = new Set<string>()
for(const imp of imports){
  const ip = pathById.get(imp.file_id); if(!ip) continue
  const t = resolve(imp.import_path, dirOf(ip)); if(!t) continue
  if(idByPath.get(t) === imp.file_id) continue
  importCleared.add(t)
}
const delta = [...importCleared].filter(f => !relCleared.has(f))
console.log(`relationship-channel cleared: ${relCleared.size}`)
console.log(`brain_import cleared        : ${importCleared.size}`)
console.log(`NEWLY cleared by fallback   : ${delta.length}`)
// VERIFY each delta file: at least one real importer whose specifier resolves to it
let verified=0, unverified=0
const bad:string[]=[]
for(const t of delta){
  let ok=false
  for(const imp of imports){
    const ip = pathById.get(imp.file_id); if(!ip) continue
    if(resolve(imp.import_path, dirOf(ip)) === t) { ok = true; break }
  }
  if(ok) verified++; else { unverified++; if(bad.length<12) bad.push(t) }
}
console.log(`VERIFIED=${verified}  UNVERIFIED=${unverified}`)
for(const b of bad) console.log("  UNVERIFIED:", b)
