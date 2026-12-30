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
const shapes: Array<[string, string]> = [
  ["ifaceExtInFile", `interface B { b: number }\ninterface A extends B { m(): void }`],
  ["ifaceExtImported", `import type { B } from "./b"\ninterface A extends B { m(): void }`],
  ["ifaceExtGenericInFile", `interface B<T> { b: T }\ninterface Widget { w: number }\ninterface A extends B<Widget> { m(): void }`],
  ["classImplInFile", `interface I { m(): void }\nclass C implements I { m(){} }`],
  ["classImplImported", `import type { I } from "./i"\nclass C implements I { m(){} }`],
  ["classImplGenericInFile", `interface I<T> { m(): void }\ninterface Widget { w: number }\nclass C implements I<Widget> { m(){} }`],
  ["classExtInFile", `class B {}\nclass C extends B {}`],
  ["classExtImported", `import { B } from "./b"\nclass C extends B {}`],
]
for (const [n, src] of shapes) {
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const u = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const ar = (res.relationships as any[]).filter(x=>x.type==="references").map(x=>`${x.source}->${x.target}`)
  const au = (res.relationships as any[]).filter(x=>x.type==="uses").map(x=>`${x.source}->${x.target}`)
  console.log("== " + n, "| truth R:", r.join(",")||"-", "| truth U:", u.join(",")||"-", "| analyz R:", ar.join(",")||"-", "| analyz U:", au.join(",")||"-")
}
