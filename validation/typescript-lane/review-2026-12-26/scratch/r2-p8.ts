import { run } from "./probe"
for (const [n, s] of [
  ["defaultOverload", `export default function overloaded(a: string): number;\nexport default function overloaded(a: number): number;\nexport default function overloaded(a: any): number { return 1 }`],
  ["defaultNoOverload", `export default function overloaded(a: any): number { return 1 }`],
  ["ambientOverload", `declare function ambientOnly(a: string): void;\ndeclare function ambientOnly(a: number): void;`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  console.log("  SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}`).join(", "))
  console.log("  EXPORTS payload:", JSON.stringify(res.exports))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
