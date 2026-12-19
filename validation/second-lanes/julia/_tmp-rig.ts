import Database from "better-sqlite3"
import fs from "node:fs"
import { execFileSync } from "node:child_process"
const db = new Database(process.argv[2], {readonly:true})
const root = ".tmp-julia-stage"
const U = "<corpus-root>/bb_tests/repositories/julia"
const show = (p: string) => execFileSync("git", ["-C", U, "show", "HEAD:" + p], { encoding: "utf8", maxBuffer: 64 << 20 })
// ── runtime vocab
const rv = new Map<string,string>()
const addV = (n: string, s: string) => { if (n && !rv.has(n)) rv.set(n,s) }
for (const line of show("base/boot.jl").split("\n")) {
  const t = line.trim(); if (!t.startsWith("#")) continue
  let r = t; while (r.startsWith("#")) r = r.slice(1); r = r.trim()
  for (const kw of ["mutable struct ", "abstract type ", "primitive type ", "struct ", "const "]) {
    if (r.startsWith(kw)) { let n = r.slice(kw.length).trim(); let k=0; while (k<n.length && /[A-Za-z0-9_!]/.test(n[k]!)) k++; if (k) addV(n.slice(0,k), "boot.jl-commented"); break }
  }
}
for (const line of show("src/builtins.c").split("\n")) { const t=line.trim(); if(!t.startsWith("add_builtin("))continue; const q1=t.indexOf('"'); if(q1<0)continue; const q2=t.indexOf('"',q1+1); if(q2<0)continue; addV(t.slice(q1+1,q2),"builtins.c") }
for (const line of show("src/builtin_proto.h").split("\n")) { const t=line.trim(); if(!t.startsWith("XX("))continue; const q1=t.indexOf('"'); if(q1<0)continue; const q2=t.indexOf('"',q1+1); if(q2<0)continue; addV(t.slice(q1+1,q2),"builtin_proto.h") }
for (const line of show("src/intrinsics.h").split("\n")) { const t=line.trim(); for (const pre of ["ADD_I(","ALIAS(","ADD_HIDDEN("]) { if(t.startsWith(pre)){ let n=t.slice(pre.length); let k=0; while(k<n.length&&/[A-Za-z0-9_!]/.test(n[k]!))k++; addV(n.slice(0,k),"intrinsics.h"); break } } }
{ const t=show("src/jltypes.c"); let i=0; const pre='jl_symbol("'; while(true){ const at=t.indexOf(pre,i); if(at<0)break; const e=t.indexOf('"',at+pre.length); if(e<0)break; addV(t.slice(at+pre.length,e),"jltypes.c"); i=e+1 } }
// ── corpus walk + text
const allFiles: string[] = []
function walk(d: string, rel: string) { for (const e of fs.readdirSync(d,{withFileTypes:true})) { const p=d+"/"+e.name; const r=rel?rel+"/"+e.name:e.name; if (e.isDirectory()) { if (e.name!==".git") walk(p,r) } else if (e.name.endsWith(".jl")) allFiles.push(r) } }
walk(root,"")
const text = new Map<string,string>(); const linesOf = new Map<string,string[]>()
for (const f of allFiles) { const t = fs.readFileSync(root+"/"+f,"utf8"); text.set(f,t); linesOf.set(f,t.split("\n")) }
// ── repo of a path & Project.toml deps
const depsOfRepo = new Map<string,Set<string>>()
const repoOf = (p: string) => p.slice(0, p.indexOf("/"))
function parseProjectDeps(toml: string): Set<string> {
  const out = new Set<string>()
  const ls = toml.split("\n"); let inDeps = false
  for (const l of ls) {
    const t = l.replace(/#.*$/,"").trim()
    if (t.startsWith("[")) { inDeps = t === "[deps]"; continue }
    if (!inDeps) continue
    const eq = t.indexOf("="); if (eq<0) continue
    let n = t.slice(0,eq).trim(); if (n.startsWith('"') && n.endsWith('"')) n = n.slice(1,-1)
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) out.add(n)
  }
  return out
}
for (const f of allFiles) {
  if (!f.endsWith("/Project.toml") && f !== "Project.toml") continue
  const repo = f.includes("/") ? f.slice(0, f.indexOf("/")) : ""
  const d = parseProjectDeps(text.get(f)!)
  const cur = depsOfRepo.get(repo) ?? new Set<string>(); for (const n of d) cur.add(n); depsOfRepo.set(repo, cur)
}
// ── present packages: root dirs + julia/stdlib/<name>
const stagedRootDirs = new Set(fs.readdirSync(root).filter(d=>fs.statSync(root+"/"+d).isDirectory()))
const presentStdlib = new Set(fs.readdirSync(root+"/julia/stdlib").filter(d=>fs.statSync(root+"/julia/stdlib/"+d).isDirectory()))
// absent stdlib from .version stubs in upstream git
const upstreamStdlib = new Set<string>()
for (const line of execFileSync("git",["-C",U,"ls-tree","HEAD","stdlib/"],{encoding:"utf8"}).split("\n")) {
  const t = line.split("\t")[1] ?? ""
  if (t.startsWith("stdlib/") && t.endsWith(".version")) upstreamStdlib.add(t.slice("stdlib/".length, -".version".length))
}
const absentStdlib = new Set([...upstreamStdlib].filter(n=>!presentStdlib.has(n)))
console.log("absentStdlib", [...absentStdlib].join(" "))
// all absent packages for each repo = deps of its Project.toml minus present dirs/stdlib
const absentDeps = new Map<string,Set<string>>()
for (const [repo, deps] of depsOfRepo) {
  const abs = new Set<string>()
  for (const d of deps) {
    if (stagedRootDirs.has(d)) continue
    if (presentStdlib.has(d)) continue
    if (absentStdlib.has(d)) { abs.add(d); continue }
    // a dep like Base, Core, Test, Random? present if in stdlib dir; otherwise absent
    if (!presentStdlib.has(d) && !stagedRootDirs.has(d)) abs.add(d)
  }
  absentDeps.set(repo, abs)
}
console.log("absentDeps by repo:", [...absentDeps].map(([r,s])=>`${r}:${s.size}`).join(" "))
// ── imports parser (better)
function parseImports(f: string): {pkgs:Set<string>, explicit:Map<string,string>} {
  const ls = linesOf.get(f) ?? []
  const pkgs = new Set<string>(); const explicit = new Map<string,string>()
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
    // split on commas at depth 0 (parens? ignore)
    const items: string[] = []
    let depth = 0, start = 0
    for (let k=0;k<m.length;k++) { const c=m[k]!; if (c==="("||c==="["||c==="{")depth++; else if (c===")"||c==="]"||c==="}")depth--; else if (c===","&&depth===0) { items.push(m.slice(start,k)); start=k+1 } }
    items.push(m.slice(start))
    let curPkg = ""
    for (let item of items) {
      item = item.replace(/#.*$/,"").trim(); if (!item) continue
      // forms: "Pkg: a, b"; "Pkg.name"; "Pkg"; ".Local: a"; "Pkg.name as alias"
      const colon = item.indexOf(":")
      const asIdx = item.indexOf(" as ")
      if (colon >= 0) {
        const left = item.slice(0, colon).trim().replace(/^\.+/,"")
        if (left) curPkg = left.split(".")[0]!
        if (curPkg) pkgs.add(curPkg)
        let right = item.slice(colon+1).trim()
        if (asIdx >= 0) right = right.slice(0, right.indexOf(" as ")).trim()
        for (const n0 of right.split(/[\s]+/)) { const n = n0.replace(/\.+$/,""); if (n && /^[A-Za-z_@][A-Za-z0-9_!]*$/.test(n)) explicit.set(n, curPkg) }
      } else {
        // dotted path list e.g. "Base.keepat!", "LinearAlgebra.norm", "DataAPI.All"
        const parts = item.split(/[\s]+/).filter(Boolean)
        for (let p0 of parts) {
          p0 = p0.replace(/^\.+/,"").replace(/\.+$/,"")
          if (!p0 || p0==="as") continue
          const segs = p0.split(".").filter(Boolean)
          if (!segs.length) continue
          if (segs.length === 1) {
            pkgs.add(segs[0]!)
            explicit.set(segs[0]!, curPkg || segs[0]!)
          } else {
            pkgs.add(segs[0]!)
            explicit.set(segs[segs.length-1]!, segs[0]!)
            // also intermediate names? `using A.B` binds B, not the leaf. Keep leaf..for `import Base: X` handled above.
          }
        }
      }
    }
    i = j+1
  }
  return {pkgs, explicit}
}
const impCache = new Map<string,{pkgs:Set<string>,explicit:Map<string,string>}>()
const imp = (f: string) => { let v=impCache.get(f); if(!v){v=parseImports(f);impCache.set(f,v)} return v }
// ── declaration scanner
function isId(c:string){return (c>="A"&&c<="Z")||(c>="a"&&c<="z")||(c>="0"&&c<="9")||c==="_"||c==="!"}
function declOnLine(line: string): {name:string, form:string} {
  const n = line.length; let i=0
  const skip=()=>{while(i<n&&(line[i]===" "||line[i]==="\t"))i++}
  const word=()=>{const s=i;while(i<n&&isId(line[i]!))i++;return line.slice(s,i)}
  skip()
  while (i<n && line[i]==="@") { i++; while(i<n&&isId(line[i]!))i++; skip() }
  const kw = word()
  if (kw==="mutable") { skip(); if (word()==="struct") { skip(); return {name:word(), form:"struct"} } return {name:"",form:""} }
  if (kw==="abstract") { skip(); if (word()==="type") { skip(); return {name:word(), form:"abstract"} } return {name:"",form:""} }
  if (kw==="primitive") { skip(); if (word()==="type") { skip(); return {name:word(), form:"primitive"} } return {name:"",form:""} }
  if (kw==="function"||kw==="macro"||kw==="struct"||kw==="const"||kw==="global"||kw==="local"||kw==="module"||kw==="baremodule") { skip(); return {name:word(), form:kw} }
  i=0; skip()
  while (i<n && line[i]==="@") { i++; while(i<n&&isId(line[i]!))i++; skip() }
  let last=""; let depth=0; let sawParen=false
  while (i<n) {
    const c=line[i]!
    if (c==="("||c==="{") { depth++; if (c==="(") sawParen=true; i++; continue }
    if (c===")"||c==="}") { depth--; i++; continue }
    if (depth===0) {
      if (isId(c)) { last=word(); if (last==="where"||last==="function"||last==="if"||last==="for"||last==="while"||last==="begin") return {name:"",form:""}; continue }
      if (c==="=" && line[i+1]!=="=") { if (sawParen) return {name:last, form:"short"}; if (last) return {name:last, form:"assign"}; return {name:"",form:""} }
    }
    i++
  }
  return {name:"",form:""}
}
const declIndex = new Map<string,{file:string,line:number,form:string}[]>()
for (const f of allFiles) {
  const ls = linesOf.get(f)!
  for (let i=0;i<ls.length;i++) {
    const line = ls[i]!
    const t = line.trim(); if (!t || t.startsWith("#")) continue
    const d = declOnLine(line)
    if (d.name) { const a = declIndex.get(d.name) ?? []; if (a.length < 500) a.push({file:f,line:i+1,form:d.form}); declIndex.set(d.name,a) }
  }
}
// ── store indexes
const symNames = new Map<string,number>()
for (const r of db.prepare("SELECT name, count(*) c FROM brain_symbol GROUP BY name").all() as any[]) symNames.set(String(r.name), Number(r.c))
const fileInfo = new Map<string,{err:number, ranges:{s:number,e:number}[]}>()
for (const r of db.prepare("SELECT relative_path p, has_syntax_errors h, error_report e FROM brain_file WHERE language='julia'").all() as any[]) {
  let ranges: {s:number,e:number}[] = []
  if (r.h) { try { for (const x of JSON.parse(r.e ?? "[]")) ranges.push({s:x.range.startLine,e:x.range.endLine}) } catch {} }
  fileInfo.set(String(r.p), { err: Number(r.h ?? 0), ranges })
}
const res = JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-residual.json","utf8")) as any[]
// ── features
const out: any[] = []
for (const r of res) {
  const leaf = r.leaf as string, tgt = String(r.tgt), f = r.p as string
  const isQual = tgt.includes(".")
  let qual = ""
  if (isQual) { const dot = tgt.indexOf("."); qual = dot > 0 ? tgt.slice(0,dot) : tgt.split(".").filter(Boolean)[0]! }
  const repo = repoOf(f)
  const I = imp(f)
  const repoAbs = absentDeps.get(repo) ?? new Set<string>()
  const fi = fileInfo.get(f) ?? {err:0,ranges:[]}
  const decls = declIndex.get(leaf) ?? []
  const sameDecl = decls.filter(d=>d.file===f)
  const declErr = decls.find(d => { const info = fileInfo.get(d.file); return info?.err && info.ranges.some(x=>d.line>=x.s && d.line<=x.e) })
  const rowErr = !!r.ln && fi.err && fi.ranges.some(x=>r.ln>=x.s && r.ln<=x.e)
  const ln = r.ln ?? r.ls ?? 1
  const line = (linesOf.get(f) ?? [])[ln-1] ?? ""
  // type parameter check: leaf listed in {..} of a struct/function/where on the row line or a preceding enclosing header line
  const typeVar = (() => {
    const ls = linesOf.get(f) ?? []
    for (let k = Math.max(0, ln-6); k < Math.min(ls.length, ln+1); k++) {
      const l = ls[k] ?? ""
      // find "where" clause or leading {...} after function/struct/macro name
      let at = 0
      while (true) { const w = l.indexOf(leaf, at); if (w<0) break; at = w+leaf.length
        // look at preceding non-space char
        let b = w-1; while (b>=0 && (l[b]===" "||l[b]==="\t")) b--
        const before = l.slice(0, w)
        const after = l.slice(w+leaf.length).trimStart()
        if (after.startsWith("}") || after.startsWith("<:") || after.startsWith(",") || after.startsWith(";")) {
          if (before.includes("where") || before.includes("{") || before.includes("struct ") || before.includes("function ")) return true
        }
      }
    }
    return false
  })()
  // ccall line check
  const ccallLine = (line.includes("@ccall") || line.includes("ccall(")) && line.includes(leaf)
  const o: any = { ln: r.ln ?? r.ls ?? null, pop: r.pop, kind: r.kind, tgt, leaf, p: f, isQual, qual, repo,
    symStore: symNames.get(leaf) ?? 0, inRuntime: rv.has(leaf), nDecl: decls.length, sameDecl: sameDecl.length,
    declErr: declErr ?? null, rowErr, typeVar, ccallLine,
    absentQual: isQual && (repoAbs.has(qual) || absentStdlib.has(qual)),
    absentExplicitFile: I.explicit.has(leaf) && (repoAbs.has(I.explicit.get(leaf)!) || absentStdlib.has(I.explicit.get(leaf)!)),
    absentImportFile: I.explicit.get(leaf) ?? null,
    repoImportsAbsent: [...I.pkgs].filter(p=>repoAbs.has(p)||absentStdlib.has(p)),
    fileAbsentPkg: I.explicit.has(leaf) ? (I.explicit.get(leaf) ?? "") : "",
  }
  out.push(o)
}
fs.writeFileSync("validation/second-lanes/julia/_tmp-rig.json", JSON.stringify(out))
// summary
const cnt = (k: string, pred: (o:any)=>boolean) => { const rows = out.filter(pred); console.log(String(rows.length).padStart(6), k); return rows }
cnt("inRuntime", o=>o.inRuntime)
cnt("inRuntime & symStore>0", o=>o.inRuntime && o.symStore>0)
cnt("absentQual", o=>o.absentQual)
cnt("absentExplicitFile", o=>o.absentExplicitFile)
cnt("sameDecl", o=>o.sameDecl>0)
cnt("nDecl>0", o=>o.nDecl>0)
cnt("declErr", o=>o.declErr)
cnt("rowErr", o=>o.rowErr)
cnt("typeVar", o=>o.typeVar)
cnt("ccallLine", o=>o.ccallLine)
cnt("qual & !absentQual", o=>o.isQual && !o.absentQual)
// classify first-match: runtime, absentQual, absentExplicit, declErr, sameDecl, otherDecl, typeVar, ccall, ...
const buckets: Record<string, any[]> = {}
const put = (k: string, o: any) => { (buckets[k] ??= []).push(o) }
for (const o of out) {
  if (o.inRuntime) put("A-runtime", o)
  else if (o.absentQual) put("B-absent-qual", o)
  else if (o.absentExplicitFile) put("C-absent-explicit-install", o)
  else if (o.declErr) put("D-decl-parse-error", o)
  else if (o.sameDecl) put("E-same-file-declared", o)
  else if (o.nDecl>0) put("F-other-file-declared", o)
  else if (o.typeVar) put("G-type-var", o)
  else if (o.ccallLine) put("H-ccall-line", o)
  else if (o.kind==="exports") put("I-exports-no-decl", o)
  else if (o.kind==="decorates") put("J-decorates", o)
  else if (o.isQual) put("K-qualified-other", o)
  else put("L-bare-none", o)
}
for (const k of Object.keys(buckets).sort()) {
  const rows = buckets[k]!
  const names = new Map<string,number>(); for (const r of rows) names.set(r.leaf,(names.get(r.leaf)||0)+1)
  console.log("=====", k, rows.length, "distinct", names.size, "::", [...names].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([n,c])=>n+":"+c).join(" "))
}
