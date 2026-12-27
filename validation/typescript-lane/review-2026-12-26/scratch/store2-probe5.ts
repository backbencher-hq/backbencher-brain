import { run, dump } from "./probe"
const cases: Array<[string,string]> = [
  ["memberUse", `import { basename as pb } from './path'\nexport function f(x: any){ return x.pb }`],
  ["bareUse", `import { basename as pb } from './path'\nexport function f(){ return pb }`],
  ["memberCall", `import { basename as pb } from './path'\nexport function f(x: any){ return x.pb() }`],
  ["typeAliasUse", `import { Foo as Bar } from './m'\nexport function f(x: Bar){ return x }`],
  ["nsTopLevel", `namespace N { export function f() {} }\nN.f()`],
  ["nsTopLevelUse", `namespace N { export const x = 1 }\nN.x`],
]
for (const [n, src] of cases) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n)
  for (const r of (res.relationships as any[]).slice(0,50)) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
