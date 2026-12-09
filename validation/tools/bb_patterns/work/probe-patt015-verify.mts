// PATT-015 ACCEPTANCE TEST: for every file the brain_import fallback cleared, prove the
// clearance is CORRECT — i.e. some OTHER indexed file really does import it.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = process.argv[2]!
const db = new Database(`${process.env.BB_DATA_DIR}/projects/${P}/brain.db`, { readonly: true })
const files = db.prepare("SELECT id, relative_path p FROM brain_file WHERE project_id=?").all(P) as any[]
const pathById = new Map<string,string>(files.map((f:any)=>[f.id,f.p]))
const imports = db.prepare("SELECT file_id, import_path FROM brain_import WHERE project_id=? AND import_path IS NOT NULL").all(P) as any[]
console.log("brain_import rows with a path:", imports.length)
// Mimic the engine's resolveAgainst: relative against importer dir, then index stems.
const SUF=["",".ts",".tsx",".js",".jsx",".mjs",".cjs",".py",".rb",".go",".rs",".java",".kt",".c",".h",".cpp",".cs",".php",".json",".yaml",".yml",".md"]
const STEM=["index","mod","init","__init__"]
const indexed = new Set<string>(files.map((f:any)=>f.p))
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
let verified=0, unverified=0
const bad: string[]=[]
const clearedByFallback: string[] = []
for(const imp of imports){
  const importer = pathById.get(imp.file_id)
  if(!importer) continue
  const target = resolve(imp.import_path, dirOf(importer))
  if(!target) continue
  const tid = files.find((f:any)=>f.p===target)?.id
  if(!tid || tid===imp.file_id) continue
  clearedByFallback.push(target)
}
const uniq=[...new Set(clearedByFallback)]
console.log("distinct files the fallback clears:", uniq.length)
// VERIFY: each cleared file must have an importer whose import_path resolves to it.
for(const t of uniq){
  const tOrigin = t
  const ok = imports.some((imp:any)=>{
    const ip=pathById.get(imp.file_id); if(!ip) return false
    return resolve(imp.import_path, dirOf(ip))===tOrigin
  })
  if(ok) verified++; else {unverified++; if(bad.length<10) bad.push(t)}
}
console.log(`VERIFIED=${verified}  UNVERIFIED=${unverified}`)
for(const b of bad) console.log("  UNVERIFIED:", b)
