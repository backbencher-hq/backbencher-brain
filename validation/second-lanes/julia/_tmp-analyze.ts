import Database from "better-sqlite3"
import fs from "node:fs"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"
const db = new Database(process.argv[2], {readonly:true})
const corpusRoot = process.argv[3]
// Read the dumped rows (pop kind tgt leaf file ln src sym ls le hasErr lineInErrRange)
const lines = fs.readFileSync("validation/second-lanes/julia/_tmp-unexplained.tsv","utf8").split("\n").filter(Boolean)
const hdr = lines.shift()!.split("\t")
const rows = lines.map(l=>{const a=l.split("\t");return {pop:a[0],kind:a[1],tgt:a[2],leaf:a[3],file:a[4],ln:+a[5]||null,src:a[6],sym:a[7],ls:+a[8]||null,le:+a[9]||null,hasErr:a[10]==="1",inErr:a[11]==="1"}})
console.log("rows", rows.length)

// Build corpus declaration index by scanning all .jl text.
// Declaration shapes:
//  - keyword decl: (function|macro|struct|mutable struct|abstract type|primitive type|const|module|baremodule|global|local) NAME
//  - short-form: NAME(...) [where ...] [::T] =   or NAME{...}(...) =  or NAME = ...
//  - @eval loops: collect symbol tokens from lines containing @eval? handled separately.
const allFiles: string[] = []
const walk=(d:string)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=d+"/"+e.name;if(e.isDirectory()){if(e.name===".git")continue;walk(p)}else if(e.name.endsWith(".jl"))allFiles.push(p)}}
walk(corpusRoot)
console.log("corpus .jl", allFiles.length)
type Decl = {file:string,line:number,text:string,form:string}
const decl = new Map<string,Decl[]>()
const ident=/[A-Za-z_\u00A1-\uFFFF][A-Za-z0-9_!]*/g
function addDecl(name:string, file:string, line:number, text:string, form:string){
  if(!name) return
  const arr=decl.get(name)??[]; if(arr.length<40) arr.push({file,line,text:text.slice(0,160),form}); decl.set(name,arr)
}
function scanDecls(text:string, rel:string){
  const ls=text.split("\n")
  for(let i=0;i<ls.length;i++){
    let l=ls[i]
    const t=l.trim()
    if(!t||t.startsWith("#"))continue
    // strip leading macro decorators like @inline @propagate_inbounds
    let u=t
    // keyword declarations
    let m=/^(?:@[A-Za-z_][A-Za-z0-9_.]*\s+)*(?:function|macro|struct|mutable\s+struct|abstract\s+type|primitive\s+type|const|global|local)\s+([A-Za-z_\u00A1-\uFFFF][A-Za-z0-9_!]*)/.exec(u)
    if(m){addDecl(m[1],rel,i+1,t,"keyword");continue}
    // short form: name(args) = / name{...}(args) = / Base.name(args) =
    let m2=/^(?:@[A-Za-z_][A-Za-z0-9_.]*\s+)*(?:[A-Za-z_][A-Za-z0-9_]*\.)*([A-Za-z_\u00A1-\uFFFF][A-Za-z0-9_!]*)\s*(?:\{[^{}]*\})?\s*\([^)]*\)\s*(?:::[^=]+)?=(?!=)/.exec(u)
    if(m2){addDecl(m2[1],rel,i+1,t,"short");continue}
    // plain assignment at top level: name = (but dangerously broad) - only if starts with identifier and " = " or "=" and not call
    let m3=/^([A-Za-z_\u00A1-\uFFFF][A-Za-z0-9_!]*)\s*(?::[^=]+)?=(?!=)/.exec(u)
    if(m3){addDecl(m3[1],rel,i+1,t,"assign");continue}
  }
}
for(const f of allFiles){let txt="";try{txt=fs.readFileSync(f,"utf8").replace(/\r/g,"")}catch{continue};scanDecls(txt,f.slice(corpusRoot.length+1))}
console.log("distinct declared names (text scan)", decl.size)

// stats
let unindexed=0, unindexedRows=0
for(const r of rows){
  const d=decl.get(r.leaf)
  const inFile=d?.some(x=>x.file===r.file)
  const exists=!!d&&d.length>0
  if(!exists){unindexedRows++;continue}
  if(r.leaf===r.leaf){ }
}
// classify
const cls: Record<string, number> = {}
const samples: Record<string,string[]> = {}
function put(k:string,r:any){cls[k]=(cls[k]||0)+1;if((samples[k]??=[]).length<8)samples[k].push(`${r.kind} ${r.tgt} @ ${r.file}:${r.ln} :: ${r.src.slice(0,90)}`)}
for(const r of rows){
  const d=decl.get(r.leaf)||[]
  if(d.length===0){put("no-corpus-declaration",r);continue}
  const same=d.find(x=>x.file===r.file)
  if(same){ if(r.hasErr)put("same-file-decl-error-file",r); else put("same-file-decl-ok-file",r); continue }
  if(r.hasErr){put("other-file-decl-row-in-error-file",r);continue}
  put("other-file-decl-ok-file",r)
}
for(const [k,n] of Object.entries(cls).sort((a,b)=>b[1]-a[1])){console.log(n,k);for(const s of samples[k]||[])console.log("   ",s)}
// output lists for inspection
fs.writeFileSync("validation/second-lanes/julia/_tmp-decl.json", JSON.stringify(Object.fromEntries([...decl.entries()].map(([k,v])=>[k,v.slice(0,6)]))))
