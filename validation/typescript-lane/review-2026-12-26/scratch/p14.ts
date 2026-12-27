import * as fs from "fs"
import * as path from "path"
import { run } from "./probe"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const parser = new P(); parser.setLanguage(L)
for (const src of [
  `export default function () {}`,
  `export default function f() {}`,
  `export default class { m(){} }`,
  `export default class C { m(){} }`,
  `const x = 1; export { x as default }`,
  `export default 42`,
]) {
  const t = parser.parse(src)
  console.log("SRC", JSON.stringify(src), "\n  ", t.rootNode.toString())
  const { res } = await run(src)
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>({name:e.name,isDefault:e.isDefault,type:e.type}))))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.isDefault!==undefined?"(isDefault="+r.metadata.isDefault+")":""}`).join(" | "))
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(","))
}
console.log("--- async function return type")
for (const src of [`async function f(){ return 1 }\nexport {}`, `export async function g(): Promise<number> { return 1 }`]) {
  const { res } = await run(src)
  console.log(src.split("\n")[0], "->", JSON.stringify(res.symbols.map((s:any)=>({name:s.name,ret:s.returnType,async:s.isAsync}))))
}
console.log("--- accessors source attribution")
for (const [n, src] of [
  ["classGetter", `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`],
  ["objGetter", `const o = { get size(){ return this.compute() }, compute(){ return 1 } }`],
  ["classSetter", `class A { set size(v: number) { this.assign(v) } assign(v: number) {} }`],
  ["classGetter+methodSameName", `class A { get x(){ return this.h() } h(){} }`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log(n, "SYMS", res.symbols.map((s:any)=>`${s.kind}:${s.name}@${s.ownerName}`).join(","), "RELS", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
console.log("--- static+instance same name")
for (const [n, src] of [
  ["methods", `class A { static m(){ staticBody() } m(){ instanceBody() } }\nfunction staticBody(){}\nfunction instanceBody(){}`],
  ["fields", `class A { static x = 1; x = 2 }`],
  ["getterMethod", `class A { get x(){ return 1 } x(){ return 2 } }`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log(n, "SYMS", res.symbols.map((s:any)=>`${s.kind}:${s.name}@${s.ownerName}${s.isStatic?"[s]":""}`).join(","), "RELS", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
console.log("--- constructor decorator")
for (const [n, src] of [
  ["ctorDec", `class A { @Inject() constructor(private svc: Svc) {} }\nclass Svc {}`],
  ["paramDec", `class A { constructor(@Inject() svc: Svc) {} }\nclass Svc {}`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log(n, "SYMS", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.decorators?" dec="+s.decorators:""}`).join(","), "RELS", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
console.log("--- namespace export metadata")
{
  const { res } = await run(`namespace N { export function f(){} }\nexport namespace M { export function g(){} }`)
  console.log("SYMS", JSON.stringify(res.symbols.map((s:any)=>({n:s.name,vis:s.visibility,exp:s.metadata?.isExported,owner:s.ownerName}))))
  console.log("RELS", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
console.log("--- optional chain variants")
for (const src of [
  `class A { m(){} }\nfunction f(a: A){ a?.m() }`,
  `class A { m(){} }\nfunction f(a: A){ a.m?.() }`,
  `class A { m(){} }\nfunction f(a: A){ a?.m?.() }`,
  `class A { m(){} }\nfunction f(a: A){ a?.["m"]() }`,
  `class A { m(){} }\nfunction f(a: A){ a! .m() }`,
]) {
  const { res } = await run(src)
  console.log(JSON.stringify(src.split("\n")[1]), "->", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""} callee=${JSON.stringify(r.metadata?.calleeExpression)} shape=${r.metadata?.calleeShape??"-"}`).join(" | "))
}
