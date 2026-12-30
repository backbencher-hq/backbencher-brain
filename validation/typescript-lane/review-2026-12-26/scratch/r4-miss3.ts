import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
for (const [n, src] of [
  ["indexSigKey", `interface Foo { [key: string]: boolean }`],
  ["paramHref", `interface A { f(e: MouseEvent, href?: string): void }`],
  ["asCastLeft", `function f(arr: string[]){ return ([...arr] as string[]).includes("x") }`],
  ["asCastDirect", `function f(x: any){ return x as string }`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  console.log("== " + n, "| truth:", refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(",") || "-")
}
