import Database from "better-sqlite3"
import fs from "node:fs"
const W = "validation/second-lanes/julia"
const res = JSON.parse(fs.readFileSync(W+"/_tmp-rig.json","utf8")) as any[]
const residual = JSON.parse(fs.readFileSync(W+"/_tmp-residual.json","utf8")) as any[]
const root = ".tmp-julia-stage"
const absRoot = ".tmp-c3-absstd"
// build map: package -> exported names (from top module file or all export statements in src/)
function exportsOfDir(dir: string): Map<string,{file:string,line:number}> {
  const out = new Map<string,{file:string,line:number}>()
  const files: string[] = []
  function walk(d:string){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=d+"/"+e.name;if(e.isDirectory())walk(p);else if(e.name.endsWith(".jl"))files.push(p)}}
  try { walk(dir) } catch { return out }
  for (const f of files) {
    const ls = fs.readFileSync(f,"utf8").split("\n")
    let i=0
    while(i<ls.length){const t=ls[i]!.trim()
      if (t.startsWith("export ")||t==="export") {
        let stmt=t; let j=i
        while((stmt.trimEnd().endsWith(",")||stmt.trim()==="export")&&j+1<ls.length){j++;stmt+=" "+ls[j]!.trim()}
        const body=stmt.replace(/^export/,"")
        // strip comments per line
        for(const part of body.split(",")){let it=part.split("#")[0]!.trim(); if(!it)continue; const as=it.indexOf(" as "); if(as>0)it=it.slice(0,as).trim(); const toks=it.split(/[\s]+/); for(const tok of toks){const n=tok.replace(/[;]/g,""); if(/^[A-Za-z_@][A-Za-z0-9_!]*$/.test(n)) { const m=n.replace(/^@/,""); if(!out.has(m)) out.set(m,{file:f.replace(root+"/","").replace(absRoot+"/",""),line:i+1}) } }}
        i=j; 
      }
      i++
    }
  }
  return out
}
// package -> exports
const stdlibs = new Map<string,Map<string,{file:string,line:number}>>()
const absDirs = fs.readdirSync(absRoot).filter(d=>fs.statSync(absRoot+"/"+d).isDirectory())
for (const d of absDirs) stdlibs.set(d, exportsOfDir(absRoot+"/"+d+"/src"))
// present corpus packages: top-level repo dirs -> module file exports (only export statements anywhere in src)
const repos = fs.readdirSync(root).filter(d=>fs.statSync(root+"/"+d).isDirectory() && d!=="julia")
const presentPkgs = new Map<string,string>()
for (const r of repos) presentPkgs.set(r.replace(/\.jl$/,""), r)
presentPkgs.set("julia","julia")
presentPkgs.set("Base","julia"); presentPkgs.set("Core","julia")
console.log("absent stdlib export counts:", [...stdlibs].map(([k,v])=>k+":"+v.size).join(" ").slice(0,600))
// find residual rows matching absent stdlib exports (leaf, or qualified target)
const hits: Record<string, any[]> = {}
for (const r of residual) {
  const leaf = r.leaf as string, tgt = String(r.tgt)
  for (const [pkg, ex] of stdlibs) {
    const q = tgt.includes(".") ? tgt.split(".").filter(Boolean) : []
    // direct qualifier match or exactly one segment after pkg
    if (q.length && q.includes(pkg)) {
      // target like Pkg.Name or BaseSparse? match leaf exported by pkg
      if (ex.has(leaf) || ex.has(tgt)) { (hits[pkg] ??= []).push(r); break }
    }
  }
}
let total=0
for (const [p, rows] of Object.entries(hits).sort((a,b)=>b[1].length-a[1].length)) { total+=rows.length; const names=new Map<string,number>(); for(const r of rows) names.set(r.leaf,(names.get(r.leaf)||0)+1); console.log("qualified-to-absent-stdlib", p, rows.length, "::", [...names].sort((a,b)=>b[1]-a[1]).slice(0,15).map(([k,v])=>k+":"+v).join(" ")) }
console.log("total qualified absent-stdlib hits:", total)
// bare leaf matches any absent stdlib export -- record
const bareHits: Record<string, any[]> = {}
for (const r of residual) {
  if (String(r.tgt).includes(".")) continue
  for (const [pkg, ex] of stdlibs) {
    if (ex.has(r.leaf)) { (bareHits[pkg] ??= []).push(r); break }
  }
}
let bt=0
for (const [p, rows] of Object.entries(bareHits).sort((a,b)=>b[1].length-a[1].length)) { bt+=rows.length; const names=new Map<string,number>(); for(const r of rows) names.set(r.leaf,(names.get(r.leaf)||0)+1); console.log("bare-leaf-absent-stdlib", p, rows.length, "::", [...names].sort((a,b)=>b[1]-a[1]).slice(0,25).map(([k,v])=>k+":"+v).join(" ")) }
console.log("total bare absent-stdlib leaf hits:", bt)
