import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["chainWithReturnType", `class A { b(): A { return this } c(){} m(){ this.b().c() } }`],
  ["chainTwoHop", `class A { svc = new Svc(); m(){ this.svc.run() } }\nclass Svc { run(){} }`],
  ["chainLocalTwoHop", `class Svc { run(){} }\nclass Cfg { svc: Svc = new Svc() }\nfunction f(cfg: Cfg){ cfg.svc.run() }`],
  ["chainLocalThreeHop", `class W { go(){} }\nclass Svc { w: W = new W() }\nclass Cfg { svc: Svc = new Svc() }\nfunction f(cfg: Cfg){ cfg.svc.w.go() }`],
  ["newCall", `class A { run(){} }\nfunction f(){ new A().run() }`],
  ["castCall", `class A { run(){} }\nfunction f(x: any){ (x as A).run() }`],
  ["parenCall", `class A { run(){} }\nfunction f(x: A){ (x).run() }`],
  ["nonNullCall", `class A { run(){} }\nfunction f(x: A | null){ x!.run() }`],
  ["fieldOfThisMethod", `class A { svc?: Svc; m(){ this.svc?.run() } }\nclass Svc { run(){} }`],
  ["destructuredArgCall", `interface S { worker: W }\nclass W { go(){} }\nfunction f({ worker }: S){ worker.go() }`],
  ["localDestructure", `class W { go(){} }\nfunction f(){ const { worker } = { worker: new W() }; worker.go() }`],
  ["arrayElementCall", `class W { go(){} }\nfunction f(items: W[]){ items[0].go() }`],
  ["forEachParam", `class W { go(){} }\nfunction f(items: W[]){ items.forEach(it => it.go()) }`],
  ["forOfTyped", `class W { go(){} }\nfunction f(items: W[]){ for (const it of items) it.go() }`],
  ["genericParamCall", `class Box<T> { value!: T; get(): T { return this.value } }\nclass W { go(){} }\nfunction f(b: Box<W>){ b.get().go() }`],
  ["localGenericNew", `class Box<T> { value!: T }\nclass W { go(){} }\nfunction f(){ const b = new Box<W>(); b.value.go() }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
