import { run } from "./probe"
for (const [n, s] of [
  ["classGetter", `class A { get size(): number { return this.compute() } compute(): number { return 1 } }`],
  ["objGetter", `const o = { get size(){ return this.compute() }, compute(){ return 1 } }`],
  ["objSetter", `const o = { set size(v: number) { this.assign(v) }, assign(v: number){} }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const sym of res.symbols) console.log("  SYM", sym.kind, sym.name, "owner=", sym.ownerName, "meta=", JSON.stringify(sym.metadata))
  for (const r of res.relationships) console.log("  REL", r.type, r.source, "->", r.target, JSON.stringify(r.metadata))
}
