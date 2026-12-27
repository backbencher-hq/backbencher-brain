import { run, dump } from "./probe"
const cases: Array<[string,string]> = [
  ["defaultFn", `export default function helper(){}\nfunction helper2(){}`],
  ["defaultExpr", `const utils = { isFunction(){} }\nexport default utils`],
  ["defaultClass", `export default class Foo { m(){} }`],
  ["defaultObj", `export default { alpha(){} }`],
  ["namedObj", `export const utils = { beta(){} }`],
  ["barrel", `export { pop } from './context.js'\nexport { a as b } from './m'`],
  ["star", `export * from './m'`],
  ["localAlias", `const var_builder = () => 1\nexport { var_builder as varNow }`],
]
for (const [n, src] of cases) {
  const { res } = await run(src, "probe.ts")
  const d = dump(res)
  console.log("==", n)
  for (const r of d.rels) if (r.type === "exports" || r.type === "imports") console.log(" ", r.type, JSON.stringify(r.from), "->", JSON.stringify(r.to), JSON.stringify(r.meta))
  console.log("  SYMS", d.syms.map((s:any)=>`${s.kind}:${s.name}@${s.owner??""}`).join(","))
  console.log("  EXPORTS", JSON.stringify(res.exports))
}
