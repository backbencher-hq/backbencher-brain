import * as fs from "node:fs"
import * as path from "node:path"
import { execFileSync } from "node:child_process"
import { detectLanguageFromPath } from "../../src/ast/language-detection"
const CR=process.env.BB_CORPUS_ROOT!
let total=0; const byLang=new Map<string,number>(); const head=[] as string[]
for(const name of fs.readdirSync(CR).sort()){
  const dir=path.join(CR,name); try{if(!fs.statSync(dir).isDirectory())continue}catch{continue}
  try{execFileSync("git",["-C",dir,"rev-parse","--git-dir"],{stdio:"ignore"})}catch{continue}
  let t:string[]; try{t=execFileSync("git",["-C",dir,"ls-files","-z"],{encoding:"utf8",maxBuffer:512*1024*1024}).split("\0").filter(Boolean)}catch{continue}
  for(const rel of t){const low=rel.toLowerCase(); if(!low.endsWith(".c")&&!low.endsWith(".h"))continue
    const abs=path.join(dir,rel); let s:number; try{s=fs.statSync(abs).size}catch{continue}; if(s>1024*1024)continue
    total++
    let lang="err"; try{lang=detectLanguageFromPath(abs,fs.readFileSync(abs,"utf8"))??"null"}catch{}
    byLang.set(lang,(byLang.get(lang)??0)+1)}
}
console.log("admitted .c/.h:",total)
for(const [k,v] of [...byLang.entries()].sort((a,b)=>b[1]-a[1])) console.log(`  ${k.padEnd(13)} ${v}  (${(v/total*100).toFixed(1)}%)`)
