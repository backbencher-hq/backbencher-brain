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
for (const [n, src] of [
  ["newNs", `namespace Ns { export class W { run(){} } }\nfunction f(){ new Ns.W() }`],
  ["newImportNs", `import * as ns from './lib'\nfunction f(){ new ns.Thing() }`],
  ["instanceofNs", `namespace Ns { export class W {} }\nfunction f(v: any){ return v instanceof Ns.W }`],
  ["instanceofImport", `import * as ns from './lib'\nfunction f(v: any){ return v instanceof ns.Thing }`],
  ["instanceofLocal", `class W {}\nfunction f(v: any){ return v instanceof W }`],
  ["newBare", `class W {}\nfunction f(){ new W() }`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  const u = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  console.log("== " + n, "| truth R:", r.join(",")||"-", "| truth U:", u.join(",")||"-")
}
