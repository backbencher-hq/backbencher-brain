import { run } from "./probe"
for (const [n, s] of [
  ["topOverload", `export function parse(a: string): number;\nexport function parse(a: number): string;\nexport function parse(a: any): any { return a }`],
  ["topOverloadBody", `function parse(a: string): number\nfunction parse(a: any): any { helper(); return a }\nfunction helper(){}`],
  ["topOverloadLocal", `namespace N { export function f(a: string): void;\nexport function f(a: any) { helper() } }\nfunction helper(){}`],
  ["topOverloadNested", `function outer(){ function inner(a: string): void;\nfunction inner(a: any) {} }`],
  ["defaultExportOverload", `export default function parse(a: string): number;\nexport default function parse(a: any): any { return a }`],
  ["singleSigOnly", `declare function f(a: string): void;`],
  ["implOnly", `function f(a: any) {}`],
  ["classOverload", `class A { m(a: string): void; m(a: number): void; m(a: any) {} }`],
  ["ambientOverload", `declare function g(a: string): void;\ndeclare function g(a: number): void;`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  console.log("  SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}${x.ownerName?"@"+x.ownerName:""}${x.parameters?`(${x.parameters.length})`:""}`).join(", "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>e.name)))
  console.log("  EXPRELS:", res.relationships.filter((r:any)=>r.type==="exports").map((r:any)=>`${r.source}->${r.target}`).join(" | "))
  console.log("  OTHER:", res.relationships.filter((r:any)=>r.type!=="exports").map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
