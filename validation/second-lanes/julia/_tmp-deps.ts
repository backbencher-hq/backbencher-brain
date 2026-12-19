import fs from "node:fs"
const root = ".tmp-julia-stage"
const W = "validation/second-lanes/julia"
const res = JSON.parse(fs.readFileSync(W+"/_tmp-rig.json","utf8")) as any[]
const residual = JSON.parse(fs.readFileSync(W+"/_tmp-residual.json","utf8")) as any[]
// list all Project.toml paths per repo
const projects: string[] = []
function walk(d:string){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=d+"/"+e.name;if(e.isDirectory()){if(e.name!==".git")walk(p)}else if(e.name==="Project.toml")projects.push(p.slice(root.length+1))}}
walk(root)
console.log("Project.toml count",projects.length)
for(const p of projects.filter(p=>p.split("/").length<=3)) console.log(" ",p)
// deps parse
function parseProjectDeps(toml: string): {deps:string[], extras:string[], compat:Record<string,string>, name:string} {
  const out = {deps:[] as string[], extras:[] as string[], compat:{} as Record<string,string>, name:""}
  const ls = toml.split("\n"); let sec = ""
  for (const l of ls) {
    const t = l.replace(/#.*$/,"").trim()
    if (t.startsWith("[")) { sec = t.replace(/[\[\]]/g,""); continue }
    if (t.startsWith("name") && sec==="") { const m=t.split("="); out.name=(m[1]??"").trim().replace(/^"|"$/g,""); continue }
    if (sec==="deps"||sec==="extras") {
      const eq=t.indexOf("="); if(eq<0)continue
      let n=t.slice(0,eq).trim(); if(n.startsWith('"')&&n.endsWith('"'))n=n.slice(1,-1)
      if(/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) (sec==="deps"?out.deps:out.extras).push(n)
    } else if (sec.startsWith("compat")) {
      const eq=t.indexOf("="); if(eq<0)continue
      let n=t.slice(0,eq).trim(); if(n.startsWith('"')&&n.endsWith('"'))n=n.slice(1,-1)
      out.compat[n]=t.slice(eq+1).trim().replace(/^"|"$/g,"")
    }
  }
  return out
}
const projInfo = new Map<string,{deps:string[],extras:string[],compat:Record<string,string>,name:string}>()
for(const p of projects) projInfo.set(p, parseProjectDeps(fs.readFileSync(root+"/"+p,"utf8")))
// present packages
const stagedDirs = new Set(fs.readdirSync(root).filter(d=>fs.statSync(root+"/"+d).isDirectory()))
const stdlibDirs = new Set(fs.readdirSync(root+"/julia/stdlib"))
// absent stdlibs from fetch dirs
const absStdDirs = new Set(fs.readdirSync(".tmp-c3-absstd"))
console.log("stagedDirs",[...stagedDirs].join(" "))
console.log("present stdlib",[...stdlibDirs].join(" "))
// imports parser
function parseImports(f: string): {pkgs:{pkg:string,line:number}[], explicit:Map<string,{pkg:string,line:number}>} {
  const ls = fs.readFileSync(root+"/"+f,"utf8").split("\n")
  const pkgs: {pkg:string,line:number}[] = []; const explicit = new Map<string,{pkg:string,line:number}>()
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
    const items: string[] = []
    let depth=0,start=0
    for (let k=0;k<m.length;k++){const c=m[k]!;if(c==="("||c==="["||c==="{")depth++;else if(c===")"||c==="]"||c==="}")depth--;else if(c===","&&depth===0){items.push(m.slice(start,k));start=k+1}}
    items.push(m.slice(start))
    let curPkg=""
    for (let item of items) {
      item = item.split("#")[0]!.trim(); if(!item)continue
      const colon = item.indexOf(":")
      if (colon>=0) {
        const left = item.slice(0,colon).trim().replace(/^\.+/,"")
        if (left) { curPkg = left.split(".")[0]!; pkgs.push({pkg:curPkg,line:i+1}) }
        let right = item.slice(colon+1).trim()
        const asIdx = right.indexOf(" as "); if (asIdx>=0) right=right.slice(0,asIdx).trim()
        for (const n0 of right.split(/\s+/)) { const n=n0.replace(/\.+$/,""); if(n&&/^@?[A-Za-z_][A-Za-z0-9_!]*$/.test(n)) explicit.set(n.replace(/^@/,""),{pkg:curPkg,line:i+1}) }
      } else {
        for (let p0 of item.split(/\s+/)) {
          p0=p0.replace(/^\.+/,"").replace(/\.+$/,""); if(!p0||p0==="as")continue
          const segs=p0.split(".").filter(Boolean); if(!segs.length)continue
          if (segs.length===1) { pkgs.push({pkg:segs[0]!,line:i+1}); if(!explicit.has(segs[0]!)) explicit.set(segs[0]!,{pkg:segs[0]!,line:i+1}) }
          else { pkgs.push({pkg:segs[0]!,line:i+1}); explicit.set(segs[segs.length-1]!,{pkg:segs[0]!,line:i+1}); for (const mid of segs.slice(1,-1)) if(!explicit.has(mid)) explicit.set(mid,{pkg:segs[0]!,line:i+1}) }
        }
      }
    }
    i=j+1
  }
  return {pkgs,explicit}
}
// governing project: nearest Project.toml walking up from file's dir
function governingProject(f: string): string | null {
  let dir = f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : ""
  while (true) {
    const cand = dir ? dir+"/Project.toml" : "Project.toml"
    if (projInfo.has(cand)) return cand
    if (!dir) return null
    const idx = dir.lastIndexOf("/")
    dir = idx>=0 ? dir.slice(0,idx) : ""
    if (dir==="" && !projInfo.has("Project.toml")) return null
  }
}
// present check: package is "present in corpus" if stagedDirs has repo name (with or without .jl) OR stdlibDirs has it OR package is Base/Core/Test/etc
function presentPkg(p: string): boolean {
  if (stagedDirs.has(p)||stagedDirs.has(p+".jl")) return true
  if (stdlibDirs.has(p)) return true
  return false
}
// check all residual rows; for each row find absent packages imported in the file
const cache = new Map<string,{pkgs:{pkg:string,line:number}[],explicit:Map<string,{pkg:string,line:number}>}>()
const imp = (f:string)=>{let v=cache.get(f);if(!v){v=parseImports(f);cache.set(f,v)}return v}
const pkgRows = new Map<string,{rows:number, explicit:number, bare:number, qual:number, files:Set<string>}>()
const unknownAbsent = new Map<string,number>()
for (const r of residual) {
  const f = r.p as string
  const leaf = r.leaf as string, tgt = String(r.tgt)
  const I = imp(f)
  const proj = governingProject(f)
  const deps = new Set<string>([...(projInfo.get(proj??"")?.deps??[]), ...(projInfo.get(proj??"")?.extras??[])])
  const qual = tgt.includes(".") ? tgt.split(".").filter(Boolean)[0]! : ""
  // candidate packages: explicit import of leaf; or qualifier; or bare import of any absent package
  const cands = new Set<string>()
  const ex = I.explicit.get(leaf)
  if (ex) cands.add(ex.pkg)
  if (qual) cands.add(qual)
  // also package may be imported under alias? skip
  let matched = false
  for (const p of cands) {
    if (presentPkg(p)) continue
    if (p==="Base"||p==="Core"||p==="Main"||p==="julia") continue
    const isDep = deps.has(p)
    const key = p + (isDep?"":"[notInProjectDeps]")
    const e = pkgRows.get(key) ?? {rows:0,explicit:0,bare:0,qual:0,files:new Set<string>()}
    e.rows++; if (ex && ex.pkg===p) e.explicit++; if (qual===p) e.qual++; if (!qual && !(ex && ex.pkg===p)) e.bare++
    e.files.add(f); pkgRows.set(key,e); matched = true
  }
  if (!matched) {
    // check if any imported absent package (bare using) covers it
    for (const q of I.pkgs) {
      if (presentPkg(q.pkg)||q.pkg==="Base"||q.pkg==="Core"||q.pkg==="Main") continue
      unknownAbsent.set(q.pkg,(unknownAbsent.get(q.pkg)||0)+0)
    }
  }
}
console.log("\n=== absent packages matched by explicit import or qualifier ===")
for (const [k,e] of [...pkgRows].sort((a,b)=>b[1].rows-a[1].rows)) console.log(String(e.rows).padStart(5), k, "exp="+e.explicit,"qual="+e.qual,"bare="+e.bare,"files="+e.files.size)
