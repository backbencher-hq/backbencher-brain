import * as fs from "fs"
import * as path from "path"
import { run } from "./probe"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const parser = new P(); parser.setLanguage(L)
const t1 = parser.parse(`class A { #step() { helper() } run() { this.#step() } }\nfunction helper(){}`)
console.log("TREE private:", t1.rootNode.toString())
const t2 = parser.parse(`class A { m(){} }\nconst a = new A()\na?.m()`)
console.log("TREE optchain:", t2.rootNode.toString())
const t3 = parser.parse(`class A { static { init() } }`)
console.log("TREE staticblock:", t3.rootNode.toString())

const cases: Array<[string, string]> = [
  ["dupMethodNames", `class A { run() { target } }\nclass B { run() { target } }\nconst target = 1`],
  ["dupMethodUses", `class A { run() { this.helper() } }\nfunction helper(){}`],
  ["overrideExternal", `class C extends External { override m() {} }`],
  ["overrideNoMember", `class B { other(){} }\nclass C extends B { override m() {} }`],
  ["staticInstanceSameField", `class A { x = 1\n static x = 2 }`],
  ["declareModuleHidden", `declare module "x" { class Hidden {} export class Vis {} }`],
  ["templateUndeclared", `function f(){ return \`\${undeclared}\` }`],
  ["templateImport", `import { fmt } from "./fmt"\nfunction f(){ return \`\${fmt}\` }`],
  ["optChainMeta", `class A { m(){} }\nconst a = new A()\na?.m()`],
  ["optChainMethodCall", `class A { m(){} }\nfunction f(a: A){ a?.m() }`],
  ["superCall", `class B { m(){} }\nclass C extends B { m(){ super.m() } }`],
  ["newOptionalMember", `class A { m(){} }\nconst a = new A()\nconst b = a.m?.()`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name + " ===")
  console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}${r.metadata?.calleeShape?" shape="+r.metadata.calleeShape:""}${r.metadata?.calleeExpression?" callee="+JSON.stringify(r.metadata.calleeExpression):""}`).join("\n     "))
}
