// Node-type census
//
// Counts every named node type over the whole available corpus and lists those the analyzer never mentions, with an example each. This is how the missing emission classes (operator applications, macro mentions, bodyless type definitions) were found.
//
// Reproducible evidence for the 2026-11-29 contract-reconciliation pass. Run from the repo root:
//   npx tsx validation/m14/fixtures/clean/<this file>
// Corpus root: BB_CORPUS_ROOT (default /home/ishaq2321/bb_tests/repositories).
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
const { getParser } = await import("/home/ishaq2321/mcp/backbencher-brain/src/ast/engine.ts")
const ROOT="/home/ishaq2321/bb_tests/repositories"
function files(dir:string,out:string[]=[]){for(const e of readdirSync(dir)){const p=join(dir,e);let s:any;try{s=statSync(p)}catch{continue}if(s.isDirectory()){if(e===".git")continue;files(p,out)}else if(p.endsWith(".icl")||p.endsWith(".dcl"))out.push(p)}return out}
const p:any = await getParser("clean")
const counts=new Map<string,number>(), ex=new Map<string,string>()
let total=0
for (const repo of ["clean-stdlib","Clyde","eastwood","Prelude","cloogle.org"]) {
  let fs:string[]=[]; try{fs=files(join(ROOT,repo))}catch{continue}
  for (const f of fs) {
    const src=readFileSync(f,"utf8")
    let root:any; try{root=(await p.parse(src,f)).rootNode}catch{continue}
    total++
    const st=[root]
    while(st.length){const n:any=st.pop(); counts.set(n.type,(counts.get(n.type)||0)+1); if(!ex.has(n.type)) ex.set(n.type, src.slice(n.startIndex, Math.min(n.endIndex, n.startIndex+60)).replace(/\n/g," "))
      for(const c of n.namedChildren) st.push(c)}
  }
}
const src=readFileSync("/home/ishaq2321/mcp/backbencher-brain/src/ast/real-clean-analyzer.ts","utf8")
const rows=[...counts.entries()].filter(([t])=>!src.includes(`"${t}"`)).sort((a,b)=>b[1]-a[1])
console.log(`files=${total} nodeTypes=${counts.size} unmentioned=${rows.length}`)
for(const [t,c] of rows.slice(0,40)) console.log(String(c).padStart(7), t.padEnd(26), (ex.get(t)||"").slice(0,58))
