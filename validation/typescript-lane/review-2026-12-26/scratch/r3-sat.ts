import { run } from "./probe"
for (const [n, s] of [
  ["satisfiesLocal", `interface C { run(): void }\nfunction f(){ const o = {} as C; o.run() }`],
  ["satExpr", `interface C { run(): void }\nfunction f(){ const o = { run(){} } satisfies C; o.run() }`],
  ["satParam", `interface C { run(): void }\nfunction f(o: any){ (o satisfies C).run() }`],
  ["asParam", `interface C { run(): void }\nfunction f(o: any){ (o as C).run() }`],
  ["satReturn", `interface C { run(): void }\nfunction f(){ return ({ run(){} } satisfies C).run() }`],
  ["asReturn", `interface C { run(): void }\nfunction f(){ return ({} as C).run() }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
