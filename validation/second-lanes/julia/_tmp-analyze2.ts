import fs from "node:fs"
const root = ".tmp-julia-stage"
const W = "validation/second-lanes/julia"
const residual = JSON.parse(fs.readFileSync(W+"/_tmp-residual.json","utf8")) as any[]
const allFiles: string[] = []
function walk(d:string,rel:string){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=d+"/"+e.name;const r=rel?rel+"/"+e.name:e.name;if(e.isDirectory()){if(e.name!==".git")walk(p,r)}else if(e.name.endsWith(".jl"))allFiles.push(r)}}
walk(root,"")
const texts = new Map<string,string>(); for(const f of allFiles) texts.set(f,fs.readFileSync(root+"/"+f,"utf8"))
// parse imports per file
type Imp = {pkgs:Map<string,number>, explicit:Map<string,{pkg:string,line:number}>}
function parseImports(f: string): Imp {
  const ls = (texts.get(f) ?? "").split("\n")
  const pkgs = new Map<string,number>(); const explicit = new Map<string,{pkg:string,line:number}>()
  let i = 0
  while (i < ls.length) {
    let raw = ls[i]!.trim()
    if (!(raw.startsWith("using ")||raw.startsWith("import ")||raw.startsWith("@reexport using ")||raw.startsWith("@reexport import "))) { i++; continue }
    raw = raw.replace(/^@reexport /,"")
    let stmt = raw; let j = i
    while (j+1 < ls.length) {
      const cur = stmt.trimEnd()
      if (cur.endsWith(",") || cur==="using" || cur==="import") { j++; stmt += " " + ls[j]!.trim() } else break
    }
    const m = stmt.startsWith("using ") ? stmt.slice(6) : stmt.slice(7)
    const items: string[] = []; let depth=0,start=0
    for (let k=0;k<m.length;k++){const c=m[k]!;if(c==="("||c==="["||c==="{")depth++;else if(c===")"||c==="]"||c==="}")depth--;else if(c===","&&depth===0){items.push(m.slice(start,k));start=k+1}}
    items.push(m.slice(start))
    let curPkg=""
    for (let item of items) {
      item = item.split("#")[0]!.trim(); if(!item)continue
      const colon = item.indexOf(":")
      if (colon>=0) {
        const left = item.slice(0,colon).trim().replace(/^\.+/,"")
        if (left) { curPkg = left.split(".")[0]!; if(!pkgs.has(curPkg)) pkgs.set(curPkg, i+1) }
        let right = item.slice(colon+1).trim()
        const asIdx = right.indexOf(" as "); if (asIdx>=0) right=right.slice(0,asIdx).trim()
        for (const n0 of right.split(/\s+/)) { const n=n0.replace(/\.+$/,""); if(n&&/^@?[A-Za-z_][A-Za-z0-9_!]*$/.test(n)) { const key=n.replace(/^@/,""); if(!explicit.has(key)) explicit.set(key,{pkg:curPkg,line:i+1}) } }
      } else {
        for (let p0 of item.split(/\s+/)) {
          p0=p0.replace(/^\.+/,"").replace(/\.+$/,""); if(!p0||p0==="as")continue
          const segs=p0.split(".").filter(Boolean); if(!segs.length)continue
          if (segs.length===1) { if(!pkgs.has(segs[0]!)) pkgs.set(segs[0]!, i+1); if(!explicit.has(segs[0]!)) explicit.set(segs[0]!,{pkg:segs[0]!,line:i+1}) }
          else { if(!pkgs.has(segs[0]!)) pkgs.set(segs[0]!, i+1); explicit.set(segs[segs.length-1]!,{pkg:segs[0]!,line:i+1}); for (const mid of segs.slice(1,-1)) if(!explicit.has(mid)) explicit.set(mid,{pkg:segs[0]!,line:i+1}) }
        }
      }
    }
    i=j+1
  }
  return {pkgs,explicit}
}
const impCache = new Map<string,Imp>()
const imp = (f:string)=>{let v=impCache.get(f);if(!v){v=parseImports(f);impCache.set(f,v)}return v}
// project files and deps
const projects = allFiles.filter(f=>f.endsWith("Project.toml"))
const projDeps = new Map<string,Set<string>>()
for(const p of projects){
  const toml = texts.get(p) ?? ""; const deps = new Set<string>(); let sec=""
  for(const l of toml.split("\n")){const t=l.replace(/#.*$/,"").trim(); if(t.startsWith("[")){sec=t.replace(/[\[\]]/g,"");continue} if(sec==="deps"||sec==="extras"||sec==="weakdeps"){const eq=t.indexOf("=");if(eq<0)continue;let n=t.slice(0,eq).trim();if(n.startsWith('"')&&n.endsWith('"'))n=n.slice(1,-1);if(/^[A-Za-z_][A-Za-z0-9_]*$/.test(n))deps.add(n)}}
  projDeps.set(p,deps)
}
const projInfoExists = (p:string)=>projDeps.has(p)
function governingProject(f: string): string | null {
  let dir = f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : ""
  while (true) {
    const cand = dir ? dir+"/Project.toml" : "Project.toml"
    if (projInfoExists(cand)) return cand
    if (!dir) return null
    const idx = dir.lastIndexOf("/")
    dir = idx>=0 ? dir.slice(0,idx) : ""
  }
}
// present packages
const stagedDirs = new Set(fs.readdirSync(root).filter(d=>fs.statSync(root+"/"+d).isDirectory()))
const stdlibDirs = new Set(fs.readdirSync(root+"/julia/stdlib"))
const absStd = new Set(fs.readdirSync(".tmp-c3-absstd"))
const present = (p:string)=> stagedDirs.has(p)||stagedDirs.has(p+".jl")||stdlibDirs.has(p)
// build module include graph: for each file, includes
type Inc = {to:string}
const includeTargets = new Map<string,string[]>()
function resolveInc(from:string, spec:string): string {
  // spec text inside include("...") possibly joinpath(dirname(@__FILE__), "..", "x.jl")
  const parts = [...spec.matchAll(/"([^"]*)"/g)].map(m=>m[1]!)
  if (!parts.length) return ""
  let baseDir = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : ""
  const first = parts[0]!
  if (first===".."||first==="."||first.endsWith(".jl")) {
    // relative
    const rel = parts.filter(x=>x!==",").join("/")
    return norm(baseDir+"/"+rel)
  }
  return norm(baseDir+"/"+first)
}
function norm(p:string):string{const segs=[];for(const s of p.split("/")){if(!s||s===".")continue;if(s==="..")segs.pop();else segs.push(s)}return segs.join("/")}
for(const f of allFiles){
  const t = texts.get(f) ?? ""
  const targets: string[] = []
  let i=0
  while(true){const at=t.indexOf("include(",i); if(at<0)break; let j=at+8; let depth=1; let k=j; while(k<t.length&&depth>0){if(t[k]==="(")depth++;else if(t[k]===")")depth--;k++}
    const inner=t.slice(j,k-1); if(inner.length<200){const tgt=resolveInc(f,inner); if(tgt&&texts.has(tgt)) targets.push(tgt)}
    i=k }
  includeTargets.set(f,targets)
}
// module roots: files starting (after comments) with module/baremodule
const moduleRoots: string[] = []
for(const f of allFiles){const t=texts.get(f)??"";const ls=t.split("\n");for(const l of ls){const x=l.trim();if(!x||x.startsWith("#")||x.startsWith('"""'))continue;if(x.startsWith("module ")||x.startsWith("baremodule ")){moduleRoots.push(f)}break}}
// reverse closure: for each file, module roots that reach it via includes (transitively)
const revInc = new Map<string,string[]>()
for(const [from,tos] of includeTargets){for(const to of tos){const a=revInc.get(to)??[];a.push(from);revInc.set(to,a)}}
const closureCache = new Map<string,Set<string>>()
function moduleClosure(f: string): Set<string> {
  const out = new Set<string>([f])
  // ancestors
  const stack=[f]
  while(stack.length){const cur=stack.pop()!;for(const p of revInc.get(cur)??[]){if(!out.has(p)){out.add(p);stack.push(p)}}}
  // include descendants of all in out
  const st2=[...out]
  while(st2.length){const cur=st2.pop()!;for(const c of includeTargets.get(cur)??[]){if(!out.has(c)){out.add(c);st2.push(c)}}}
  return out
}
const clos = (f:string)=>{let v=closureCache.get(f);if(!v){v=moduleClosure(f);closureCache.set(f,v)}return v}
// for each residual row compute absent-package candidates
const rows = residual.map((r:any)=>({...r}))
const candCounts = new Map<string,{importPkg:number, qual:number, files:Set<string>, deps:number, notDeps:number}>()
for(const r of rows){
  const f=r.p as string, leaf=r.leaf as string, tgt=String(r.tgt)
  const I=imp(f)
  const proj=governingProject(f)
  const deps=projDeps.get(proj??"") ?? new Set<string>()
  const cands = new Map<string,{via:string,deps:boolean}>()
  // explicit import in file
  const ex=I.explicit.get(leaf); if(ex&&!present(ex.pkg)&&ex.pkg!=="Base"&&ex.pkg!=="Core"&&ex.pkg!=="Main") cands.set(ex.pkg,{via:"explicit",deps:deps.has(ex.pkg)||[...deps].includes(ex.pkg)})
  // qualifier
  if(tgt.includes(".")){const q=tgt.split(".").filter(Boolean)[0]!; if(!present(q)&&q!=="Base"&&q!=="Core"&&q!=="Main") cands.set(q,{via:cands.get(q)?.via==="explicit"?"explicit":"qual",deps:deps.has(q)})}
  // bare using in closure
  for(const cf of clos(f)){const CI=imp(cf)
    if(CI.pkgs.has(leaf)&&!present(leaf)&&leaf!=="Base"&&leaf!=="Core"&&leaf!=="Main") cands.set(leaf,{via:"bareUse",deps:deps.has(leaf)})
    // qualifier imported in closure
    if(tgt.includes(".")){const q=tgt.split(".").filter(Boolean)[0]!; if(CI.pkgs.has(q)&&!present(q)&&q!=="Base"&&q!=="Core"&&q!=="Main"&&!cands.has(q)) cands.set(q,{via:"qualClosure",deps:deps.has(q)})}
  }
  for(const [p,c] of cands){
    const e=candCounts.get(p)??{importPkg:0,qual:0,files:new Set<string>(),deps:0,notDeps:0}
    if(c.via==="explicit")e.importPkg++; if(c.via==="qual"||c.via==="qualClosure")e.qual++; e.files.add(f); if(c.deps)e.deps++;else e.notDeps++
    candCounts.set(p,e)
  }
}
console.log("absent-package candidates among residual rows (any proof not yet checked):")
for(const [p,e] of [...candCounts].sort((a,b)=>(b[1].importPkg+b[1].qual)-(a[1].importPkg+a[1].qual))) console.log(String(e.importPkg+e.qual).padStart(4),p,"exp="+e.importPkg,"qual="+e.qual,"deps="+e.deps,"notDeps="+e.notDeps,"files="+e.files.size, present(p)?"PRESENT":"")
