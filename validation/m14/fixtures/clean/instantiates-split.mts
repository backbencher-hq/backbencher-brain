// The instantiates split
//
// Splits the truth-only `instantiates` rows into declared-CONSTRUCTOR / declared-FUNCTION / other. That split is what proved 501 of the 962 were the oracle's uppercase rule, not the analyzer's silence.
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
const p:any = await getParser("clean")
// declared constructor / type names per file, independent of the analyzer: type_definition name children
const collector = (root:any) => {
  const ctors = new Set<string>(), funcs = new Set<string>()
  const st=[root]
  while(st.length){const n:any=st.pop()
    if(n.type==="type_definition"){ for(const c of n.namedChildren) if(c.type==="constructor") ctors.add(c.text) }
    if(n.type==="function_declaration"||n.type==="operator_definition"){
      const nm=n.childForFieldName?.("name")?.text ?? n.namedChildren.find((c:any)=>c.type==="identifier"||c.type==="constructor")?.text
      if(nm) funcs.add(nm)
    }
    for(const c of n.namedChildren) st.push(c)}
  return {ctors, funcs}
}
const stats:any = {instCtor:0, instFunc:0, instOther:0, ex:[]}
for (const repo of ["clean-stdlib","Clyde","eastwood","Prelude","cloogle.org"]) {
  let fs:string[]=[]; try{fs=files(join(ROOT,repo))}catch{continue}
  for (const f of fs) {
    const src=readFileSync(f,"utf8"); const root=(await p.parse(src,f)).rootNode
    const r=new A().analyze(root,src,f); const truth=deriveCleanEdges(root)
    const ak=new Set(r.relationships.map((e:any)=>`${e.type}|${e.source}|${e.target}`))
    const {ctors,funcs}=collector(root)
    for(const e of truth){ if(e.label!=="instantiates")continue; if(ak.has(`instantiates|${e.from}|${e.target}`))continue
      const t=e.target
      if(ctors.has(t)) {stats.instCtor++; if(stats.ex.length<5)stats.ex.push(`CTOR ${f.replace(ROOT+"/","")}: ${e.from} -> ${t}`)}
      else if(funcs.has(t)) stats.instFunc++
      else {stats.instOther++; if(stats.ex.length<10)stats.ex.push(`OTHER ${f.replace(ROOT+"/","")}: ${e.from} -> ${t}`)}
    }
  }
}
console.log(JSON.stringify(stats,null,1))
