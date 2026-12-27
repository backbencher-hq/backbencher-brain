import { run } from "./probe"
for (const [name, src] of [
  ["arrayDestructure", `const arr = [1]\nconst [a, b] = arr`],
  ["arrayDestructureDefault", `const arr = [1]\nconst [a = 9] = arr`],
  ["arrayDestructureRest", `const arr = [1]\nconst [f1, ...rest] = arr`],
  ["objectDestructure", `const obj = { a: 1 }\nconst { a } = obj`],
  ["objectDestructureRename", `const obj = { a: 1 }\nconst { a: b } = obj`],
  ["objectDestructureRest", `const obj = { a: 1 }\nconst { ...rest } = obj`],
  ["nestedDestructure", `const obj = { a: { b: 1 } }\nconst { a: { b } } = obj`],
  ["destructureWithTypeUse", `interface A { x: number }\nconst obj = { a: null as any }\nconst { a }: A = obj`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(", "))
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ?? "", (r.metadata as any)?.isTypeReference ? "[TR]" : "")
}
