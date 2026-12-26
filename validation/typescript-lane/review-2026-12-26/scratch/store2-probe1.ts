import { run, dump } from "./probe"
const cases: Array<[string,string]> = [
  ["alias", `import { basename as pathBasename } from './path'\nexport function f(p: string) { return pathBasename(p) }`],
  ["default", `import def from './m'\ndef()`],
  ["namespace", `import * as ns from './m'\nns.f()`],
  ["typeAlias", `import { Foo as Bar } from './m'\nlet x: Bar`],
  ["requireEquals", `import m = require('./m')\nm.f()`],
]
for (const [n, src] of cases) {
  const { res } = await run(src, "probe.ts")
  const d = dump(res)
  console.log("==", n)
  for (const r of d.rels) if (r.type === "imports" || r.type === "calls" || r.type === "references" || r.type === "uses") console.log(" ", r.type, JSON.stringify(r.from), "->", JSON.stringify(r.to), JSON.stringify(r.meta))
}
