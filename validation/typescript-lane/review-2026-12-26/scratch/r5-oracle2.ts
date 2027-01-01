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
  ["asQualified", `function f(x: any){ return x as Ns.W }`],
  ["asBare", `class W {}\nfunction f(x: any){ return x as W }`],
  ["asBareUndeclared", `function f(x: any){ return x as W }`],
  ["instanceofMemberImport", `import * as ns from './lib'\nfunction f(v: any){ return v instanceof ns.Thing }`],
  ["instanceofMemberNs", `namespace Ns { export class W {} }\nfunction f(v: any){ return v instanceof Ns.W }`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  const u = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  console.log("== " + n, "| truth R:", r.join(",")||"-", "| truth U:", u.join(",")||"-")
}
