import { run } from "./probe"
for (const [name, src] of [
  ["ns-leak", `namespace N { export function f(){} }`],
  ["ns-export-leak", `namespace N { export function f(){} }\nexport namespace M { export function g(){} }`],
  ["ns-local", `namespace N { export const x = 1 }`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log(name, "EXPORTS:", JSON.stringify(res.exports.map((e:any)=>e.name)), "RELS:", res.relationships.filter((r:any)=>r.type==="exports").map((r:any)=>`${r.source}->${r.target}`).join(" | "))
}
