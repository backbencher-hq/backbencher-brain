import { run } from "./probe"
for (const [name, src] of [
  ["iface-member-type", `interface B { y: number }\ninterface A { x: B }`],
  ["type-alias-rhs", `interface B { y: number }\ntype T = B`],
  ["var-annot", `interface A { x: number }\nconst v: A = null as any`],
  ["array-destructure", `const arr = [1]\nconst [a, b] = arr`],
  ["obj-destructure-rename", `const obj = { a: 1 }\nconst { a: b } = obj`],
  ["rest-destructure", `const arr = [1]\nconst [f1, ...rest] = arr`],
  ["nested-destructure", `const obj = { a: { b: 1 } }\nconst { a: { b } } = obj`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log(name, res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${(r.metadata as any)?.relationshipType?"("+(r.metadata as any).relationshipType+")":""}`).join(" | "))
}
