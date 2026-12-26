import { run } from "./probe"
for (const [name, src] of [
  ["implementsWidgetArg", `interface I<T> { x: T }\ninterface Widget { w: number }\nclass C implements I<Widget> { x = null as any }`],
  ["nsAmbiguousTwoNamespaces", `namespace A { export function f() {} }\nnamespace B { export function f() {} }\nA.f()`],
  ["nsLocalCaller", `namespace N { export function f() {} }\nfunction g(){ N.f() }`],
  ["nsQualifiedMemberType", `namespace N { export class C {} }\nconst x: N.C = null as any`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ?? "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "", (r.metadata as any)?.isTypeReference ? "[TR]" : "")
}
