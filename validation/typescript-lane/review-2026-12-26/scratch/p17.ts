import { run } from "./probe"
for (const [name, src] of [
  ["ambientReturn", `interface Foo { a: number }\ndeclare function f(): Foo`],
  ["ambientParam", `interface Foo { a: number }\ndeclare function f(a: Foo): void`],
  ["overloadSigParam", `interface Foo { a: number }\nfunction f(a: Foo): void\nfunction f(a: any) {}\n`],
  ["nominalSigParam", `interface Foo { a: number }\nfunction f(a: Foo): void {}`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name, res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}`).join(" | "))
}
