import { run } from "./probe"
for (const [n, s] of [
  ["ctorRef", `class A { constructor(private svc: Svc) { svc.init() } }\nclass Svc { init(){} }`],
  ["propParamRef", `class A { constructor(public readonly name: string) {} }`],
  ["classFieldRef", `class A { svc = new Svc() }\nclass Svc {}`],
  ["thisFieldRef", `class A { s = 1; m(){ return this.s } }`],
  ["classRefName", `class A { m(){ return A } }`],
  ["interfaceMemberRef", `interface I { a: number }\nconst x: I = { a: 1 }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ? "("+(r.metadata as any).relationshipType+")" : "")
}
