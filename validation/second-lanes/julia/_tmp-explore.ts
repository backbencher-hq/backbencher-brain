import Database from "better-sqlite3"
import fs from "node:fs"
const db = new Database(process.argv[2], {readonly:true})
const root = ".tmp-julia-stage"
const lines = fs.readFileSync("validation/second-lanes/julia/_tmp-unexplained.tsv","utf8").split("\n").filter(Boolean)
const hdr = lines.shift()!.split("\t")
const rows = lines.map(l=>{const a=l.split("\t");const o:any={};hdr.forEach((h,i)=>o[h]=a[i]);o.ln=+o.ln||null;return o})
// count leaves in each shape
const leaves = new Map<string,number>()
for (const r of rows) leaves.set(r.leaf,(leaves.get(r.leaf)||0)+1)
// build corpus declaration scan (cheap version: identifier token positions with decl keywords)
// Instead: check for each leaf whether it appears in a declaration line in any .jl
const files: string[] = []
function walk(d: string) { for (const e of fs.readdirSync(d,{withFileTypes:true})) { const p=d+"/"+e.name; if (e.isDirectory()) { if (e.name!==".git") walk(p) } else if (e.name.endsWith(".jl")) files.push(p) } }
walk(root)
console.log("corpus .jl", files.length)
// scan for declarations: keywords + short-form
const declByLeaf = new Map<string,string[]>()
const want = new Set(leaves.keys())
function scanFile(f: string, text: string) {
  const ls = text.split("\n")
  for (let i=0;i<ls.length;i++) {
    const l = ls[i]!
    const t = l.trim()
    if (!t || t.startsWith("#")) continue
    // extract candidate declared identifier tokens
    // keyword: function|macro|struct|mutable struct|abstract type|primitive type|const|module|baremodule
    let idx = 0
    let rest = t
    // strip leading decorators @xxx
    while (rest.startsWith("@") ) { let j=0; while(j<rest.length && !/\s/.test(rest[j]!)) j++; rest = rest.slice(j).trimStart() }
    const kwMatch = (kw: string) => rest.startsWith(kw + " ") || rest.startsWith(kw + "\t")
    let name: string | null = null
    if (kwMatch("function")) name = rest.slice(9).split(/[({ \t]/)[0] ?? null
    else if (kwMatch("macro")) name = rest.slice(6).split(/[({ \t]/)[0] ?? null
    else if (rest.startsWith("mutable struct ")) name = rest.slice(15).split(/[({< \t]/)[0] ?? null
    else if (rest.startsWith("struct ")) name = rest.slice(7).split(/[({< \t]/)[0] ?? null
    else if (rest.startsWith("abstract type ")) name = rest.slice(14).split(/[{< \t]/)[0] ?? null
    else if (rest.startsWith("primitive type ")) name = rest.slice(15).split(/[{< \t]/)[0] ?? null
    else if (kwMatch("const")) name = rest.slice(6).split(/[{< \t(]/)[0] ?? null
    else if (rest.startsWith("module ") || rest.startsWith("baremodule ")) name = rest.split(/\s+/)[1] ?? null
    if (name) { const nm = name.replace(/[^A-Za-z0-9_!].*$/,""); if (want.has(nm)) { const a = declByLeaf.get(nm) ?? []; if (a.length<6) a.push(f.slice(root.length+1)+":"+(i+1)+" ["+t.slice(0,60)+"]"); declByLeaf.set(nm,a) } }
    // short form: NAME(args) = or NAME{...}(...) = ; also "const NAME ="
    for (const m of [1,2]) {}
  }
}
for (const f of files) scanFile(f, fs.readFileSync(f,"utf8"))
const hasDeclLeaves = [...declByLeaf.keys()]
let rowsWithDecl = 0
for (const r of rows) if (declByLeaf.has(r.leaf)) rowsWithDecl++
console.log("leaves with static decl", hasDeclLeaves.length, "of", want.size, "rows with static decl", rowsWithDecl)
for (const [k,v] of [...declByLeaf].sort((a,b)=>b[1].length-a[1].length).slice(0,60)) console.log("DECL",k,v[0])
fs.writeFileSync("validation/second-lanes/julia/_tmp-decl-scan.json", JSON.stringify(Object.fromEntries(declByLeaf)))
