import { run, dump } from "./probe"
const cases: Array<[string,string]> = [
  ["fileFieldAccess", `const props = { a: 1 }\nconst b = props.a`],
  ["fileFieldAccessCross", `import { C } from './c'\nconst c = new C()\nconst b = c.x`],
  ["nsCrossFile", `import { N } from './m'\nN.f()`],
  ["nsCrossNs", `import * as M from './m'\nM.N.f()`],
  ["nsConstArrow", `namespace N { export const f = () => 1 }\nN.f()`],
]
for (const [n, src] of cases) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n)
  for (const r of (res.relationships as any[])) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
  console.log("  SYMS", (res.symbols as any[]).map(s=>`${s.kind}:${s.name}@${s.ownerName??""}`).join(","))
}
