import Database from "better-sqlite3"
import fs from "node:fs"
const db = new Database(process.argv[2], {readonly:true})
const root = ".tmp-julia-stage"
const res = JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-residual.json","utf8")) as any[]
// walk corpus
const files: string[] = []
function walk(d: string) { for (const e of fs.readdirSync(d,{withFileTypes:true})) { const p=d+"/"+e.name; if (e.isDirectory()) { if (e.name!==".git") walk(p) } else if (e.name.endsWith(".jl")) files.push(p.slice(root.length+1)) } }
walk(root)
function isIdent(c: string) { return (c>="A"&&c<="Z")||(c>="a"&&c<="z")||(c>="0"&&c<="9")||c==="_"||c==="!" }
// declaration scanner (character based). Returns name declared on this line, "" if none.
function declName(line: string): string {
  let i = 0
  const n = line.length
  const skip = () => { while (i<n && (line[i]===" "||line[i]==="\t")) i++ }
  const word = () => { const s=i; while (i<n && isIdent(line[i]!)) i++; return line.slice(s,i) }
  skip()
  // strip decorators @foo
  while (i<n && line[i]==="@") { i++; while (i<n && isIdent(line[i]!)) i++; skip() }
  const kw = (() => { const s=i; while (i<n && isIdent(line[i]!)) i++; return line.slice(s,i) })()
  if (kw==="mutable") { skip(); const w=word(); if (w==="struct") { skip(); return word() } return "" }
  if (kw==="abstract") { skip(); const w=word(); if (w==="type") { skip(); return word() } return "" }
  if (kw==="primitive") { skip(); const w=word(); if (w==="type") { skip(); return word() } return "" }
  if (kw==="function"||kw==="macro"||kw==="struct"||kw==="const"||kw==="global") { skip(); const w=word(); return w }
  if (kw==="module"||kw==="baremodule") { skip(); const w=word(); return w }
  // short form: name(...) = or name{...}(...) = ; also qualified Base.name(...) =
  // reset and scan from start (after decorators)
  i = 0; skip()
  while (i<n && line[i]==="@") { i++; while (i<n && isIdent(line[i]!)) i++; skip() }
  let last = ""
  let depth = 0
  let sawParen = false
  while (i<n) {
    const c = line[i]!
    if (c==="(" || c==="{") { depth++; if (c==="(") sawParen = true; i++; continue }
    if (c===")" || c==="}") { depth--; i++; continue }
    if (depth===0) {
      if (isIdent(c)) { const w=word(); last=w; continue }
      if (c==="." && last!=="") { i++; skip(); const w=word(); if (w) last=w; continue }
      if (c==="=" && sawParen && line[i+1]!=="=") return last
      if (c==="=" ) return ""   // assignment without parens: local variable, we may want it separately
    }
    i++
  }
  return ""
}
const declByLeaf = new Map<string, {file:string,line:number}[]>()
const want = new Set(res.map(r=>r.leaf))
const fileLines = new Map<string,string[]>()
for (const f of files) {
  let txt = ""; try { txt = fs.readFileSync(root+"/"+f,"utf8") } catch { continue }
  const ls = txt.split("\n"); fileLines.set(f, ls)
  for (let i=0;i<ls.length;i++) {
    const line = ls[i]!
    const d = declName(line)
    if (d && want.has(d)) { const a = declByLeaf.get(d) ?? []; if (a.length<50) a.push({file:f,line:i+1}); declByLeaf.set(d,a) }
  }
}
console.log("declared leaves among residual:",declByLeaf.size,"of",want.size,"rows with any decl:",res.filter(r=>declByLeaf.has(r.leaf)).length)
// how many have decl in same file
let same=0, other=0, none=0
const samples: Record<string,string[]> = {}
for (const r of res) {
  const d = declByLeaf.get(r.leaf)
  if (!d) { none++; continue }
  if (d.some(x=>x.file===r.p)) { same++; (samples.same ??= []).push(r.kind+" "+r.tgt+" @"+r.p+":"+r.ln+" decl@"+d.filter(x=>x.file===r.p).map(x=>x.line).join(",")) }
  else { other++; (samples.other ??= []).push(r.kind+" "+r.tgt+" @"+r.p+":"+r.ln+" decl@"+d.slice(0,2).map(x=>x.file+":"+x.line).join(",")) }
}
console.log("same-file decl",same,"other-file decl",other,"no decl",none)
for (const k of Object.keys(samples)) { console.log("==",k); for (const s of samples[k].slice(0,25)) console.log("  ",s) }
fs.writeFileSync("validation/second-lanes/julia/_tmp-decl-scan2.json", JSON.stringify(Object.fromEntries(declByLeaf)))
