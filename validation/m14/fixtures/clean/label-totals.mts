// Per-label analyzer vs oracle totals
//
// Counts both sides on the WHOLE admitted corpus (every file, no stride), so the rotation cannot move a number. This is the instrument behind the docs' final table.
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
const compared = new Set(["extends","implements","instantiates","overrides","calls","references"])
const aTot:any={}, tTot:any={}, aOnly:any={}, tOnly:any={}
for (const repo of ["clean-stdlib","Clyde"]) {
  const all = files(join(ROOT, repo)).sort()
  for (const f of all) {
    const src = readFileSync(f,"utf8")
    const root = (await p.parse(src, f)).rootNode
    const r = new A().analyze(root, src, f)
    const truth = deriveCleanEdges(root)
    const tk = new Set(truth.map((e:any)=>`${e.label}|${e.from}|${e.target}`))
    const ak = new Set(r.relationships.map((e:any)=>`${e.type}|${e.source}|${e.target}`))
    for (const e of r.relationships) { const l=e.type; if(!compared.has(l))continue; aTot[l]=(aTot[l]||0)+1 }
    for (const e of truth) { if(!compared.has(e.label))continue; tTot[e.label]=(tTot[e.label]||0)+1 }
    for (const k of ak) { const l=k.split("|")[0]; if(!compared.has(l))continue; if(!tk.has(k)) aOnly[l]=(aOnly[l]||0)+1 }
    for (const k of tk) { const l=k.split("|")[0]; if(!compared.has(l))continue; if(!ak.has(k)) tOnly[l]=(tOnly[l]||0)+1 }
  }
}
console.log("label        analyzer  truth  A-only  T-only")
for (const l of ["calls","instantiates","implements","overrides","references","extends"])
  console.log(l.padEnd(13), String(aTot[l]||0).padStart(7), String(tTot[l]||0).padStart(6), String(aOnly[l]||0).padStart(7), String(tOnly[l]||0).padStart(7))
