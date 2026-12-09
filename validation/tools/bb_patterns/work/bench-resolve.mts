// How expensive is resolveAgainst? Count candidate attempts on the real corpus.
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const files = db.prepare("SELECT id, relative_path AS relativePath FROM brain_file WHERE project_id=?").all(projectId) as any[]
const indexedPaths = new Set(files.map((f:any)=>f.relativePath))
const importTargets = db.prepare("SELECT r.target_external AS ext, r.source_symbol_id AS src, s.file_id AS srcFile FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id=r.source_symbol_id WHERE r.project_id=? AND r.relationship_type='imports'").all(projectId) as any[]
const imports = db.prepare("SELECT file_id AS fileId, import_path AS importPath FROM brain_import WHERE project_id=?").all(projectId) as any[]
console.log("importTargets:", importTargets.length, "brain_import:", imports.length)
const SUF = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".rb", ".go", ".rs", ".lua", ".ex", ".exs", ".clj", ".java", ".kt", ".c", ".h", ".cpp", ".cs", ".php", ".pl", ".sh", ".erl", ".jl", ".swift", ".scala", ".json", ".yaml", ".yml", ".toml", ".md"]
const STEMS = ["index","mod","init","__init__"]
const posixJoin=(d:string,s:string)=>{ if(s.startsWith("/")) return s.slice(1); if(!d) return s; const parts=(d+"/"+s).split("/"); const out:string[]=[]; for(const p of parts){ if(p===""||p===".") continue; if(p===".."){out.pop();continue} out.push(p)} return out.join("/") }
let attempts=0
const resolve = (spec:string,dir:string)=>{ const bases = spec.startsWith(".")?[dir]:[""]; for(const b of bases){ const j=posixJoin(b,spec); for(const s of SUF){ attempts++; if(indexedPaths.has(j+s)) return j+s } for(const st of STEMS) for(const s of SUF){ if(!s) continue; attempts++; if(indexedPaths.has(j+"/"+st+s)) return j+"/"+st+s } } return null }
const t0=performance.now()
for(const row of importTargets){ if(!row.ext) continue; const spec = row.ext.includes(":")?row.ext.slice(0,row.ext.indexOf(":")):row.ext; attempts++; resolve(spec, "") }
console.log("importTargets resolve: attempts", attempts, "ms", Math.round(performance.now()-t0))
let a2=0; const t1=performance.now()
for(const imp of imports){ if(!imp.importPath) continue; a2++; resolve(imp.importPath, "") }
console.log("brain_import resolve: attempts", a2, "ms", Math.round(performance.now()-t1))
