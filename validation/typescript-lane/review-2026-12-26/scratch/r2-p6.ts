import { run } from "./probe"
for (const [n, s] of [
  ["exportEquals", `const api = { go(){} }\nexport = api`],
  ["exportEqualsObj", `export = { go(){} }`],
  ["exportAsNs", `export as namespace MyLib`],
  ["topOverloadExport", `export function parse(a: string): number;\nexport function parse(a: number): string;\nexport function parse(a: any): any { return a }`],
  ["topOverload", `function parse(a: string): number;\nfunction parse(a: any): any { return a }\nexport { parse }`],
  ["overloadTwoGroup", `export function a(x: string): string;\nexport function a(x: any): any { return x }\nexport function b(y: string): string;\nexport function b(y: any): any { return y }`],
] as Array<[string,string]>) {
  const { res } = await run(s, "probe.ts")
  console.log("=== " + n)
  console.log("  SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}`).join(", "))
  console.log("  EXP:", JSON.stringify(res.exports.map((e:any)=>({n:e.name,def:e.isDefault,type:e.type}))))
  console.log("  EXPRELS:", res.relationships.filter((r:any)=>r.type==="exports").map((r:any)=>`${r.source}->${r.target}`).join(" | "))
  console.log("  RELS:", res.relationships.filter((r:any)=>r.type!=="exports").map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
