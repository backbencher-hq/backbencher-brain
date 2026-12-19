import Database from "better-sqlite3"
import fs from "node:fs"
const db = new Database(process.argv[2], {readonly:true})
const root = ".tmp-julia-stage"
// ── corpus text cache
const linesOf = new Map<string,string[]>()
const fileText = new Map<string,string>()
const allFiles: string[] = []
function walk(d: string, rel: string) { for (const e of fs.readdirSync(d,{withFileTypes:true})) { const p=d+"/"+e.name; const r=rel?rel+"/"+e.name:e.name; if (e.isDirectory()) { if (e.name!==".git") walk(p,r) } else if (e.name.endsWith(".jl")) allFiles.push(r) } }
walk(root, "")
for (const f of allFiles) { try { const t = fs.readFileSync(root+"/"+f,"utf8"); fileText.set(f,t); linesOf.set(f,t.split("\n")) } catch {} }
// ── early/runtime vocab re-derive (cleaned)
import { execFileSync } from "node:child_process"
const U = "<corpus-root>/bb_tests/repositories/julia"
const show = (p: string) => execFileSync("git", ["-C", U, "show", "HEAD:" + p], { encoding: "utf8", maxBuffer: 64 << 20 })
const rv: Record<string,string> = {}
function addV(n: string, src: string) { if (n && !(n in rv)) rv[n] = src }
for (const line of show("base/boot.jl").split("\n")) {
  const t = line.trim(); if (!t.startsWith("#")) continue
  let r = t; while (r.startsWith("#")) r = r.slice(1); r = r.trim()
  for (const kw of ["mutable struct ", "abstract type ", "primitive type ", "struct ", "const "]) {
    if (r.startsWith(kw)) { let n = r.slice(kw.length).trim(); let k=0; while (k<n.length && /[A-Za-z0-9_!]/.test(n[k]!)) k++; if (k) addV(n.slice(0,k), "boot.jl-commented"); break }
  }
}
for (const line of show("src/builtins.c").split("\n")) {
  const t = line.trim(); if (!t.startsWith("add_builtin(")) continue
  const q1 = t.indexOf('"'); if (q1<0) continue; const q2 = t.indexOf('"', q1+1); if (q2<0) continue
  addV(t.slice(q1+1,q2), "builtins.c:add_builtin")
}
for (const line of show("src/builtin_proto.h").split("\n")) {
  const t = line.trim(); if (!t.startsWith("XX(")) continue
  const parts = t.slice(3).split(/[,)]/); // parts[0]=cname, parts[1]="jlname" or space
  const q1 = t.indexOf('"'); if (q1<0) continue; const q2 = t.indexOf('"', q1+1); if (q2<0) continue
  addV(t.slice(q1+1,q2), "builtin_proto.h:XX")
}
for (const line of show("src/intrinsics.h").split("\n")) {
  const t = line.trim()
  for (const pre of ["ADD_I(", "ALIAS(", "ADD_HIDDEN("]) {
    if (t.startsWith(pre)) { let n = t.slice(pre.length); let k=0; while (k<n.length && /[A-Za-z0-9_!]/.test(n[k]!)) k++; addV(n.slice(0,k), "intrinsics.h"); break }
  }
}
{
  const t = show("src/jltypes.c"); let i = 0
  const pre = 'jl_symbol("'
  while (true) { const at = t.indexOf(pre, i); if (at<0) break; const e = t.indexOf('"', at+pre.length); if (e<0) break; addV(t.slice(at+pre.length, e), "jltypes.c:jl_symbol"); i = e+1 }
}
console.log("runtime vocab size", Object.keys(rv).length)
// ── store indexes
const symNames = new Map<string,number>()
for (const r of db.prepare("SELECT name, count(*) c FROM brain_symbol GROUP BY name").all() as any[]) symNames.set(String(r.name), Number(r.c))
const fileInfo = new Map<string,{err:number, ranges:{s:number,e:number}[]}>()
for (const r of db.prepare("SELECT relative_path p, has_syntax_errors h, error_report e FROM brain_file WHERE language='julia'").all() as any[]) {
  let ranges: {s:number,e:number}[] = []
  if (r.h) { try { for (const x of JSON.parse(r.e ?? "[]")) ranges.push({s:x.range.startLine,e:x.range.endLine}) } catch {} }
  fileInfo.set(String(r.p), { err: Number(r.h ?? 0), ranges })
}
// ── declaration scanner (char-based)
function isId(c:string){return (c>="A"&&c<="Z")||(c>="a"&&c<="z")||(c>="0"&&c<="9")||c==="_"||c==="!"}
function declOnLine(line: string): {name:string, form:string} {
  const n = line.length
  // leading decorators and keywords
  let i=0; const skip=()=>{while(i<n&&(line[i]===" "||line[i]==="\t"))i++}
  const word=()=>{const s=i;while(i<n&&isId(line[i]!))i++;return line.slice(s,i)}
  skip()
  const leadDecorators:string[] = []
  while (i<n && line[i]==="@") { i++; while(i<n&&isId(line[i]!))i++; skip() }
  const kw = word()
  if (kw==="mutable") { skip(); const w=word(); if (w==="struct") { skip(); return {name:word(), form:"struct"} } return {name:"",form:""} }
  if (kw==="abstract") { skip(); const w=word(); if (w==="type") { skip(); return {name:word(), form:"abstract"} } return {name:"",form:""} }
  if (kw==="primitive") { skip(); const w=word(); if (w==="type") { skip(); return {name:word(), form:"primitive"} } return {name:"",form:""} }
  if (kw==="function"||kw==="macro"||kw==="struct"||kw==="const"||kw==="global"||kw==="local"||kw==="module"||kw==="baremodule") { skip(); return {name:word(), form:kw} }
  // short form: scan tokens at depth 0: last identifier before '(' ... ')' '=' ; or bare "name = "
  i=0; skip()
  while (i<n && line[i]==="@") { i++; while(i<n&&isId(line[i]!))i++; skip() }
  let last=""; let depth=0; let sawParen=false; let firstIdent=""
  while (i<n) {
    const c=line[i]!
    if (c==="("||c==="{") { depth++; if (c==="(") sawParen=true; i++; continue }
    if (c===")"||c==="}") { depth--; i++; continue }
    if (depth===0) {
      if (isId(c)) { const w=word(); if (!firstIdent) firstIdent=w; last=w; continue }
      if (c==="=" && line[i+1]!=="=") {
        if (sawParen) return {name:last, form:"short"}
        if (last && !sawParen) return {name:last, form:"assign"}
        return {name:"",form:""}
      }
    }
    i++
  }
  return {name:"",form:""}
}
// build declaration index for all lines (name -> [{file,line,form}])
const declIndex = new Map<string,{file:string,line:number,form:string}[]>()
for (const f of allFiles) {
  const ls = linesOf.get(f)!
  for (let i=0;i<ls.length;i++) {
    const line = ls[i]!
    const t = line.trim()
    if (!t || t.startsWith("#")) continue
    const d = declOnLine(line)
    if (d.name) { const a = declIndex.get(d.name) ?? []; if (a.length < 200) a.push({file:f,line:i+1,form:d.form}); declIndex.set(d.name,a) }
  }
}
console.log("decl names", declIndex.size)
const res = JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-residual.json","utf8")) as any[]
const out: any[] = []
const stat = (k: string) => { console.log(k) }
const counts: Record<string, number> = {}
const inc = (k: string, n=1) => { counts[k]=(counts[k]||0)+n }
const samples: Record<string,string[]> = {}
const smp = (k:string, s:string) => { const a = samples[k] ??= []; if (a.length<10) a.push(s) }
// loop/generator literal index
const genLiterals = new Map<string,string[]>()
for (const f of allFiles) {
  const ls = linesOf.get(f)!
  for (let i=0;i<ls.length;i++) {
    const line = ls[i]!
    if (!line.includes("for ") && !line.includes("for(")) continue
    // collect :Name literals on this line and following continuation lines until 'in' ... tuple close; and check next 5 lines for @eval
    let joined = line
    let j = i
    while (j+1 < ls.length && (ls[j]!.trimEnd().endsWith(",") || ls[j]!.trimEnd().endsWith("[")) && j-i < 4) { j++; joined += " " + ls[j]!.trim() }
    const body = ls.slice(i+1, Math.min(ls.length, j+3)).join(" ")
    const isEval = body.includes("@eval")
    if (!isEval) continue
    let at = 0
    while (true) {
      const k = joined.indexOf(":", at); if (k<0) break
      let e = k+1; while (e<joined.length && isId(joined[e]!)) e++
      const nm = joined.slice(k+1,e)
      if (nm && /^[A-Za-z_]/.test(nm) && (e>=joined.length || !isId(joined[e]??" "))) {
        const a = genLiterals.get(nm) ?? []; if (a.length<5) a.push(`${f}:${i+1}`); genLiterals.set(nm,a)
      }
      at = e
    }
  }
}
// Symbol(fname,'!') style: detect concurrent
// file import index: for each file, set of package names imported (using/import) AND explicit names imported
type Imp = {pkgs:Set<string>, explicit:Map<string,string>}
const importsOf = (f: string): Imp => {
  const ls = linesOf.get(f) ?? []
  const pkgs = new Set<string>(); const explicit = new Map<string,string>()
  let i=0
  while (i<ls.length) {
    const t = ls[i]!.trim()
    if (!(t.startsWith("using ")||t.startsWith("import "))) { i++; continue }
    let stmt = t; let j=i
    while ((stmt.trimEnd().endsWith(",") || stmt.trim()==="using" || stmt.trim()==="import") && j+1<ls.length) { j++; stmt += " " + ls[j]!.trim() }
    const m = stmt.startsWith("using ") ? stmt.slice(6) : stmt.slice(7)
    let curPkg = ""
    for (const raw of m.split(",")) {
      const item = raw.replace(/#.*$/,"").trim(); if (!item) continue
      const colon = item.indexOf(":")
      if (colon>0) {
        curPkg = item.slice(0, colon).trim().replace(/^\.+/,"").split(".")[0] ?? ""
        const nm = item.slice(colon+1).trim()
        if (curPkg) pkgs.add(curPkg)
        for (const n of nm.split(/[.\s]+/)) if (n) explicit.set(n, curPkg)
      } else {
        const nm2 = item.replace(/^\.+/,"")
        const p = (nm2.split(".")[0] ?? "").split(" ")[0]!
        if (p) pkgs.add(p)
        if (curPkg) for (const n of nm2.split(/[.\s]+/)) if (n) explicit.set(n, curPkg)
      }
    }
    i = j+1
  }
  return {pkgs, explicit}
}
// absent packages: derive from staged dirs / stdlib
const stagedTop = new Set(fs.readdirSync(root).filter(d=>fs.statSync(root+"/"+d).isDirectory()))
const stdlibPresent = new Set(fs.readdirSync(root+"/julia/stdlib"))
const absentStdlib = new Set<string>()
for (const d of stdlibPresent) { if (!fs.existsSync(root+"/julia/stdlib/"+d+"/Project.toml") && !fs.statSync(root+"/julia/stdlib/"+d).isDirectory()) {} }
// absent stdlib = those with only .version in git; from _tmp-packages.json
const pkgsInfo = JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-packages.json","utf8"))
const absentSet = new Set<string>([...pkgsInfo.absentStdlib, ...pkgsInfo.notStagedDeps])
console.log("absentSet", absentSet.size)
const importCache = new Map<string,Imp>()
const imp = (f:string) => { let v=importCache.get(f); if (!v) { v=importsOf(f); importCache.set(f,v) } return v }
for (const r of res) {
  const leaf = r.leaf as string
  const tgt = String(r.tgt)
  const qual = tgt.includes(".") ? tgt.split(".")[0]! : ""
  const isQual = tgt.includes(".")
  const f = r.p as string
  const fi = fileInfo.get(f) ?? {err:0,ranges:[]}
  const decls = declIndex.get(leaf) ?? []
  const sameDecl = decls.filter(d=>d.file===f)
  // parse error coverage of declaration
  let declInErr = false; let declErrRec: string | null = null
  for (const d of decls) {
    const info = fileInfo.get(d.file)
    if (info?.err && info.ranges.some(x=>d.line>=x.s && d.line<=x.e)) { declInErr = true; declErrRec = `${d.file}:${d.line}`; break }
  }
  const line = (linesOf.get(f) ?? [])[r.ln ?? r.ls ?? 1 - 1] ?? ""
  const rowErr = !!r.ln && fi.err && fi.ranges.some(x=>r.ln>=x.s && r.ln<=x.e)
  const I = imp(f)
  // class tests
  const isGenerated = genLiterals.has(leaf) || genLiterals.has(leaf.replace(/!$/,""))
  const absentQual = isQual && absentSet.has(qual)
  const absentImport = I.explicit.get(leaf) ?? (I.explicit.has("@"+leaf) ? I.explicit.get("@"+leaf) : undefined)
  const absentPkgImported = [...I.pkgs].some(p=>absentSet.has(p))
  const inRuntime = leaf in rv
  const o: any = { ln: r.ln ?? r.ls ?? null, pop: r.pop, kind: r.kind, tgt, leaf, p: f, qual, isQual, symStore: symNames.get(leaf) ?? 0,
    decls: decls.length, sameDecl: sameDecl.length, declInErr, declErrRec, rowErr, isGenerated, absentQual, absentImport, absentPkgImported, inRuntime, rowErrFile: !!fi.err }
  out.push(o)
  // coarse bucket (first match order): runtime, generated, absentQual, absentImport, declInErr, sameDecl, otherDecl, exports, decorates, qualified-present, none
  if (inRuntime) inc("1-runtime")
  else if (isGenerated) inc("2-generated")
  else if (absentQual) inc("3-absent-qual")
  else if (absentImport) inc("4-absent-explicit-import")
  else if (declInErr) inc("5-decl-in-parse-error")
  else if (sameDecl.length) inc("6-same-file-decl")
  else if (decls.length) inc("7-other-file-decl")
  else if (r.kind==="exports") inc("8-exports-no-decl")
  else if (r.kind==="decorates") inc("9-decorates")
  else if (isQual) inc("10-qualified-present-or-unknown")
  else if (absentPkgImported) inc("11-bare-absent-pkg-imported")
  else inc("12-none")
  if (r.kind==="exports" && decls.length===0) smp("exports-no-decl", `${tgt} @ ${f}:${r.ln}`)
  if (r.kind==="decorates") smp("decorates", `${tgt} @ ${f}:${r.ln} :: ${line.trim().slice(0,80)}`)
  if (r.kind==="calls" && !inRuntime && !isGenerated && !absentQual && !absentImport && !declInErr && !sameDecl.length && !decls.length && isQual) smp("qual-unknown", `${tgt} @ ${f}:${r.ln} :: ${line.trim().slice(0,90)}`)
  if (r.kind!=="exports" && r.kind!=="decorates" && !inRuntime && !isGenerated && !absentQual && !absentImport && !declInErr && !sameDecl.length && !decls.length && !isQual) smp("bare-none", `${tgt} @ ${f}:${r.ln} :: ${line.trim().slice(0,90)}`)
}
for (const k of Object.keys(counts).sort()) console.log(String(counts[k]).padStart(6), k)
for (const k of Object.keys(samples)) { console.log("== samples", k); for (const s of samples[k]) console.log("  ", s) }
fs.writeFileSync("validation/second-lanes/julia/_tmp-facts.json", JSON.stringify(out))
