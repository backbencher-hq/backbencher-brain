import { run } from "./probe"
for (const [name, src] of [
  ["R010-exact-ledger", `interface I<T> { x: T }\nclass C implements I<string> { x = "a" }`],
  ["R010-no-self-member", `interface I<T> { x: number }\nclass C implements I<string> { x = 1 }`],
  ["R010-ifaceNoMembers", `interface I<T> {}\nclass C implements I<string> {}`],
  ["R010-typeAliasGeneric", `type Box<T> = { v: T }`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ?? "", (r.metadata as any)?.localBinding ? "[LB:"+(r.metadata as any).bindingKind+"]" : "")
}
