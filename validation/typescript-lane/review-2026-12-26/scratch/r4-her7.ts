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
const shapes: Array<[string, string]> = [
  ["implImportedGeneric", `import type { I } from "./i"\nimport type { Widget } from "./w"\nclass C implements I<Widget> { m(){} }`],
  ["ifaceImportedGeneric", `import type { B } from "./b"\nimport type { Widget } from "./w"\ninterface A extends B<Widget> { m(): void }`],
  ["ifaceExtMulti", `interface B { b: number }\ninterface C2 { c: number }\ninterface A extends B, C2 { m(): void }`],
  ["ifaceExtDotted", `namespace Ns { export interface B { b: number } }\ninterface A extends Ns.B { m(): void }`],
  ["classImplDotted", `namespace Ns { export interface I { m(): void } }\nclass C implements Ns.I { m(){} }`],
]
for (const [n, src] of shapes) {
  const t = p.parse(src)
  console.log("== " + n, "| truth R:", refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(",")||"-", "| truth U:", uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(",")||"-")
}
