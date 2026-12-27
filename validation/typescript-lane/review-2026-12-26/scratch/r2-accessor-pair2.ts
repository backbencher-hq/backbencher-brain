import { run } from "./probe"
for (const [n, s] of [
  ["pairGetter", `class A { get size(): number { return this.compute() } set size(v: number) { this.assign(v) } compute(): number { return 1 } assign(v: number) {} }`],
  ["pairOnlyGetterBody", `class A { get size(): number { return helper() } set size(v: number) {} }\nfunction helper(){}`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  console.log("  SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}@${x.ownerName} L${x.range.startLine}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
