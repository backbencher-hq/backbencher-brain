import { run } from "./probe"
for (const [n, s] of [
  ["thisChain", `class A { b(): A { return this } c(){} m(){ this.b().c() } }`],
  ["paramChain", `class A { b(): A { return this } c(){} }\nfunction f(a: A){ a.b().c() }`],
  ["chainTwo", `class A { b(): A { return this } c(): A { return this } m(){ this.b().c().c() } }`],
  ["unknownReturn", `class A { b() { return this } c(){} m(){ this.b().c() } }`],
  ["otherClassReturn", `class B { c(){} }\nclass A { b(): B { return new B() } m(){ this.b().c() } }`],
  ["staticChain", `class A { static make(): A { return new A() } run(){} }\nconst x = A.make().run()`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
