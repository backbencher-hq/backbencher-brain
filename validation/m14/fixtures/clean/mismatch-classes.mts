// Mismatch classes with witnesses
//
// Groups every analyzer-only edge by its metadata class and prints witnesses, so a residual is a named shape rather than a number.
//
// Reproducible evidence for the 2026-11-29 contract-reconciliation pass. Run from the repo root:
//   npx tsx validation/m14/fixtures/clean/<this file>
// Corpus root: BB_CORPUS_ROOT (default /home/ishaq2321/bb_tests/repositories).
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
const { getParser } = await import("/home/ishaq2321/mcp/backbencher-brain/src/ast/engine.ts")
const mod:any = await import("/home/ishaq2321/mcp/backbencher-brain/src/ast/real-clean-analyzer.ts")
const A = Object.values(mod).find((v:any)=>typeof v==="function"&&/Analyzer$/.test(v.name)) as any
const { deriveCleanEdges } = await import("/home/ishaq2321/mcp/backbencher-brain/script/m14/differential.ts")
const ROOT="/home/ishaq2321/bb_tests/repositories"
function files(dir:string,out:string[]=[]){for(const e of readdirSync(dir)){const p=join(dir,e);let s:any;try{s=statSync(p)}catch{continue}if(s.isDirectory()){if(e===".git")continue;files(p,out)}else if(p.endsWith(".icl")||p.endsWith(".dcl"))out.push(p)}return out}
const p:any=await getParser("clean")
const groups=new Map<string,{n:number,ex:string[]}>()
const bump=(k:string,ex:string)=>{const g=groups.get(k)??{n:0,ex:[]};g.n++;if(g.ex.length<2)g.ex.push(ex);groups.set(k,g)}
for (const repo of ["clean-stdlib","Clyde","eastwood","Prelude","cloogle.org"]) for (const f of files(join(ROOT,repo))) {
  const src=readFileSync(f,"utf8"); const root=(await p.parse(src,f)).rootNode
  const r=new A().analyze(root,src,f); const truth=deriveCleanEdges(root)
  const tk=new Set(truth.map((e:any)=>`${e.label}|${e.from}|${e.target}`))
  for(const e of r.relationships){ if(!["calls","references","implements","overrides","instantiates"].includes(e.type))continue
    if(tk.has(`${e.type}|${e.source}|${e.target}`))continue
    const m=e.metadata??{}
    const kind = m.context ?? m.relationshipType ?? (m.isDerive ? "derive" : (m.className ? "class" : "-"))
    const k=`${e.type} :: ${kind}`
    bump(k,`${f.replace(ROOT+"/","")}: ${e.source}->${e.target}`)}
}
for(const [k,g] of [...groups.entries()].sort((a,b)=>b[1].n-a[1].n).slice(0,14)) console.log(String(g.n).padStart(6),k,"|",g.ex.join(" ; ").slice(0,80))
