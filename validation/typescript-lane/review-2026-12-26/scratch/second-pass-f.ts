import { run } from "./probe"
// Focused: does the wave-3 gate leave a DUPLICATE (file)-sourced uses row for declaration-owned type mentions?
for (const [name, src] of [
  ["moduleVarAnnotation", `interface A { x: number }\nconst v: A = null as any`],
  ["moduleFnReturn", `interface A { x: number }\nfunction f(): A { return null as any }`],
  ["moduleFnParam", `interface A { x: number }\nfunction f(a: A) {}`],
  ["moduleAsCast", `interface A { x: number }\nconst v = {} as A`],
  ["moduleSatisfies", `interface A { x: number }\nconst v = {} satisfies A`],
  ["moduleGenericMention", `interface Box<T> { v: T }\ninterface Widget {}\nconst b: Box<Widget> = null as any`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ?? "", (r.metadata as any)?.isTypeReference ? "[TR]" : "", (r.metadata as any)?.localBinding ? "[LB]" : "")
}
