import { run } from "./probe"
for (const [n, s] of [
  ["fnOverload", `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }`],
  ["fnOverloadCall", `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }\nparse("x")`],
  ["classOverload", `class A { m(a: string): void; m(a: number): void; m(a: any) {} }`],
  ["methodOverloadsBody", `class A { m(a: string): void;\nm(a: number): void;\nm(a: any) { helper() } }\nfunction helper(){}`],
  ["ctorOverload", `class A { constructor(a: string); constructor(a: number); constructor(a: any) {} }`],
  ["fnOverloadRefs", `function parse(a: string): number;\nfunction parse(a: number): string;\nfunction parse(a: any): any { return a }\nconst x = parse`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
