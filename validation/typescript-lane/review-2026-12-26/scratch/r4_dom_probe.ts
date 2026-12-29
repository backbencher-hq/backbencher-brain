import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
const { run } = await import("./probe")
for (const [n, src] of [
  ["instanceof", `export function f(el: any, key: string) { return el instanceof SVGElement && el instanceof HTMLElement }`],
  ["typeof-as", `const BaseClass = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement`],
  ["annotation-dom", `export function f(el: HTMLElement) { return el }`],
] as Array<[string,string]>) {
  const root = p.parse(src).rootNode
  const or = [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src, "t.ts")
  const an = (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}`)
  console.log("==", n, "\n   oracle:", or.join(", ")||"-", "\n   analyzer:", an.join(", ")||"-")
}
