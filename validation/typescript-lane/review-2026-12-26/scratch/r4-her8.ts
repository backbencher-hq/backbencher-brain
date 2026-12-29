import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const uses: any = await import(path.join(ROOT, "script/m14/oracles/typescript-uses.ts"))
const { run } = await import("./probe")
for (const f of ["interface-extends","generic-heritage-args","generic-heritage","heritage-parameterized-leaves"]) {
  const src = fs.readFileSync(`validation/m14/fixtures/typescript/${f}.ts`, "utf8")
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const u = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, f+".ts")
  const ar = (res.relationships as any[]).filter(x=>x.type==="references").map(x=>`${x.source}->${x.target}`)
  const au = (res.relationships as any[]).filter(x=>x.type==="uses").map(x=>`${x.source}->${x.target}`)
  const missR = r.filter((x:string)=>!ar.includes(x)); const missU = u.filter((x:string)=>!au.includes(x))
  const extraR = ar.filter((x:string)=>!r.includes(x)); const extraU = au.filter((x:string)=>!u.includes(x))
  console.log("== " + f, "\n   MISSING R:", missR.join(",")||"-", "| MISSING U:", missU.join(",")||"-", "\n   EXTRA R:", extraR.join(",")||"-", "| EXTRA U:", extraU.join(",")||"-")
}
