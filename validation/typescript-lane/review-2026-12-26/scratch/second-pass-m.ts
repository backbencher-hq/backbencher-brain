import { run } from "./probe"
for (const [name, src] of [
  ["typeAliasGenericRHS", `interface A { x: number }\ntype Pair = [A, A]`],
  ["ifaceMethodParam", `interface A { x: number }\ninterface I { m(a: A): void }`],
  ["typeParamName", `interface A { x: number }\nfunction f<T extends A>(v: T): T { return v }`],
  ["callExprModule", `function h(){}\nh()`],
  ["newAtModule", `class A {}\nconst a = new A()`],
  ["spreadModule", `function h(){}\nconst list = [h]`],
  ["objLiteralModule", `function h(){}\nconst obj = { h }`],
  ["exportConstRefModule", `function h(){}\nexport const f = h`],
  ["moduleIife", `function h(){}\n;(() => h())()`],
  ["enumValueModule", `function h(){}\nenum E { A = 1 }\nconst x = E.A`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.isTypeReference?"[TR]":""}`).join(" | "))
}
