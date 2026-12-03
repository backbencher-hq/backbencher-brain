/** Exactly which `uses` rows the fix added, and why 150 tokens produced 9 rows. */
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"
const CR = process.env.BB_CORPUS_ROOT!
const EXTS=["css","less","sass"]; const CAP=1024*1024
const files:string[]=[]
for (const repo of readdirSync(CR).sort()) {
  const rd=path.join(CR,repo); let rs:any; try{rs=statSync(rd)}catch{continue}; if(!rs.isDirectory())continue
  let tr:string[]; try{tr=execFileSync("git",["-C",rd,"ls-files","-z"],{encoding:"utf8",maxBuffer:512*1024*1024}).split("\0").filter(Boolean)}catch{continue}
  for(const rel of tr){const low=rel.toLowerCase(); if(!EXTS.some(e=>low.endsWith("."+e)))continue
    const abs=path.join(rd,rel); if(!existsSync(abs))continue; try{if(statSync(abs).size>CAP)continue}catch{continue}; files.push(abs)}
}
files.sort()
let ext=0,res=0; const exts=new Map<string,number>()
for (const f of files) {
  const repo = f.split("/").slice(-0)[0]
  let r:any; try{ r=await parseFile(f, path.basename(path.dirname(f)), {projectRoot:path.dirname(path.dirname(f))} as any)}catch{continue}
  if(!r)continue
  for(const x of (r.relationships??[]) as any[]){
    const md=(x.metadata??{}) as any
    if(md.isAnimationRef!==true)continue
    if(md.isExternalTarget===true){ext++; exts.set(String(x.target),(exts.get(String(x.target))??0)+1)}
  }
}
console.log(`files: ${files.length}`)
console.log(`animation rows marked external now: ${ext}`)
console.log(`distinct targets: ${exts.size}`)
for(const [k,v] of [...exts].sort((a,b)=>b[1]-a[1]).slice(0,20)) console.log(`   ${k}  x${v}`)
