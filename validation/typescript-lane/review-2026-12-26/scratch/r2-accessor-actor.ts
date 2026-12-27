import { run } from "./probe"
for (const [n, s] of [
  ["classGetter", `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`],
  ["classSetter", `class A { set size(v: number) { this.assign(v) } assign(v: number) {} }`],
  ["objGetter", `const o = { get size(){ return this.compute() }, compute(){ return 1 } }`],
  ["objSetter", `const o = { set size(v: number) { this.assign(v) }, assign(v: number){} }`],
  ["classGetterHelper", `class A { get size(): number { return helper() } }\nfunction helper(){}`],
  ["objGetterHelper", `const o = { get size(){ return helper() } }\nfunction helper(){}`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  console.log("  SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}@${x.ownerName ?? "-"}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
