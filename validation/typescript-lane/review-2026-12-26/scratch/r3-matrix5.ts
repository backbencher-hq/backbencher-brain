import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["chainReturnType", `class A { b(): A { return this } c(){} m(){ this.b().c() } }`],
  ["chainReturnType2", `class A { b(): A { return this } m(){ this.b().c().c() } c(){} }`],
  ["localObjMemberType", `class W { go(){} }\nfunction f(){ const o = { w: new W() }; o.w.go() }`],
  ["localObjAnnotatedMember", `class W { go(){} }\ninterface Cfg { w: W }\nfunction f(){ const o: Cfg = { w: new W() }; o.w.go() }`],
  ["satisfiesLocal", `interface C { m(): void }\nfunction f(){ const o = { m(){} } satisfies C; o.m() }`],
  ["asCastLocal", `interface C { m(): void }\nfunction f(){ const o = { m(){} } as C; o.m() }`],
  ["ifaceMemberReadInFn", `interface I { a: string }\nfunction f(x: I){ return x.a }`],
  ["ifaceMemberWriteInFn", `interface I { a: string }\nfunction f(x: I){ x.a = "z" }`],
  ["staticBlockLocal", `class A { static { const w = new W(); w.go() } }\nclass W { go(){} }`],
  ["staticBlockThis", `class A { static init(){} static { this.init() } }`],
  ["ctorThisCall", `class A { constructor(){ this.init() } init(){} }`],
  ["getterThisField", `class A { private _x = 1; get x(): number { return this._x } }`],
  ["duplicateCalls", `class A { run(){ helper(); helper() } }\nfunction helper(){}`],
  ["duplicateUses", `class A { m(){ return this.x + this.x } x = 1 }`],
  ["arrowCallbackInMethod", `class A { m(items: number[]){ return items.map((n) => this.k(n)) } k(n: number){ return n } }`],
  ["methodInModuleArrow", `const f = () => { return helper() }\nfunction helper(){}`],
  ["lineCheck", `class A {\n  m() {\n    helper()\n  }\n}\nfunction helper(){}`],
  ["lineCheckMulti", `function f() {\n  const x = 1\n  return helper(\n    x\n  )\n}\nfunction helper(v: number){}`],
  ["generatorCall", `function* g(){ yield helper() }\nfunction helper(){}`],
  ["asyncFnCall", `async function f(){ return await helper() }\nfunction helper(){}`],
  ["awaitThenCall", `class A { run(){} }\nfunction f(){ const a = new A(); return a?.run() }`],
  ["templateCallInFn", `class A { m(){} }\nfunction f(a: A){ return \`\${a.m()}\` }`],
  ["ternaryReceiver", `class A { run(){} }\nfunction f(a: A){ return a ? a.run() : null }`],
  ["newTarget", `class A { constructor(){} m(){} }\nfunction f(){ return new A() }`],
  ["classExprArrow", `const f = () => { class K { m(){} }; return new K() }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), "L"+r.line_number, (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
