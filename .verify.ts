import * as path from "node:path"; import * as fs from "node:fs"
const ROOT=process.cwd()
const wts:any = await import("web-tree-sitter")
const P=wts.Parser??wts.default??wts, Lang=wts.Language??wts.default?.Language
await P.init({ locateFile: () => path.join(ROOT,"node_modules","web-tree-sitter","tree-sitter.wasm") })
const l=await Lang.load(fs.readFileSync(path.join(ROOT,"wasm","tree-sitter-julia.wasm")))
const p=new P(); p.setLanguage(l)
const root=p.parse(fs.readFileSync("<corpus-root>/bb_tests/repositories/julia/base/multidimensional.jl","utf8")).rootNode
const {deriveJuliaContainsTruth}=await import("./script/m14/oracles/julia-contains")
const all=(deriveJuliaContainsTruth(root) as any[])
console.log("total contains rows:", all.length)
const ops=all.filter((r:any)=>{ const t=String(r.target??""); return /[+\-*:]$/.test(t) })
console.log("rows ending in an operator:", ops.length)
for (const r of ops.slice(0,6)) console.log(`   O: ${JSON.stringify(r.source)} -> ${JSON.stringify(r.target)}`)
