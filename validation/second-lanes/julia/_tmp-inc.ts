import fs from "node:fs"
const root=".tmp-julia-stage"
const files:string[]=[]; function walk(d:string){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=d+"/"+e.name;if(e.isDirectory()){if(e.name!==".git")walk(p)}else if(e.name.endsWith(".jl"))files.push(p)}} walk(root)
const texts=new Map<string,string>(); for(const f of files) texts.set(f,fs.readFileSync(f,"utf8"))
function norm(p:string){const s=[];for(const x of p.split("/")){if(!x||x===".")continue;if(x==="..")s.pop();else s.push(x)}return s.join("/")}
function includesOf(f:string):{to:string,line:number}[]{
  const t=texts.get(f)??""; const out:{to:string,line:number}[]=[]; let i=0
  while(true){const at=t.indexOf("include(",i); if(at<0)break; let j=at+8,depth=1,k=j; while(k<t.length&&depth>0){if(t[k]==="(")depth++;else if(t[k]===")")depth--;k++}
    const inner=t.slice(j,k-1); const line=t.slice(0,at).split("\n").length
    if(inner.length<250){
      const lits=[...inner.matchAll(/"([^"]*)"/g)].map(m=>m[1]!)
      if(lits.length===1){
        let rel=lits[0]!
        let to=norm((f.includes("/")?f.slice(0,f.lastIndexOf("/")):"")+"/"+rel)
        if(!to.endsWith(".jl")) to=to+".jl"
        if(texts.has(to)) out.push({to,line})
      } else if(lits.length>1){
        // joinpath parts: find sequence of literals; ignore "@__DIR__"/"@__FILE__"
        const parts=lits.filter(x=>x!=="@__DIR__"&&x!=="@__FILE__"&&x!=="@__SOURCE_DIRECTORY__")
        if(parts.length){ let rel=parts.join("/"); let to=norm((f.includes("/")?f.slice(0,f.lastIndexOf("/")):"")+"/"+rel); if(!to.endsWith(".jl"))to+=".jl"; if(texts.has(to)) out.push({to,line}) }
      }
    }
    i=k
  }
  return out
}
const inc=new Map<string,{to:string,line:number}[]>()
let total=0, missing=0
for(const f of files){const r=includesOf(f); if(r.length)inc.set(f,r); total+=r.length}
console.log("files",files.length,"include edges",total,"files with includes",inc.size)
const byExt=new Map<string,number>()
// raw count of include( occurrences
let raw=0; for(const f of files){const t=texts.get(f)??""; let i=0; while(true){const at=t.indexOf("include(",i); if(at<0)break; raw++; i=at+1}}
console.log("raw include( occurrences",raw)
// module roots
const modRoots:string[]=[]
for(const f of files){const t=texts.get(f)??""; for(const l of t.split("\n")){const x=l.trim(); if(!x||x.startsWith("#")||x.startsWith('"""')||x.startsWith("'"))continue; if(x.startsWith("module ")||x.startsWith("baremodule ")){modRoots.push(f);break} if(x.startsWith("using ")||x.startsWith("import ")||x.startsWith("include(")||x.startsWith("export "))continue; break}}
console.log("module files",modRoots.length)
// check examples
for(const s0 of ["StaticArrays.jl/src/StaticArrays.jl","StaticArrays.jl/src/linalg.jl","julia/stdlib/Dates/src/Dates.jl","julia/stdlib/Dates/src/types.jl","LanguageServer.jl/src/LanguageServer.jl","Graphs.jl/src/Graphs.jl"]){ const s=root+"/"+s0; console.log(s0,"->",(inc.get(s)??[]).slice(0,8).map(x=>x.to.slice(root.length+1)).join(",")) }
// check dependency repos top: Documenter, Flux, GLM, DataFrames
for(const s of [".tmp-julia-stage/Documenter.jl/src/Documenter.jl",".tmp-julia-stage/Flux.jl/src/Flux.jl",".tmp-julia-stage/GLM.jl/src/GLM.jl",".tmp-julia-stage/DataFrames.jl/src/DataFrames.jl",".tmp-julia-stage/LanguageServer.jl/src/LanguageServer.jl"]){const k=s.slice(root.length+1); console.log(k,"->",(inc.get(k)??[]).map(x=>x.to).join(",").slice(0,200))}
