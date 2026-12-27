import { run, dump } from "./probe"
for (const [n, src] of [
  ["typeOnlyAlias", `import type { Foo as Bar } from './m'\nlet y: Bar`],
  ["typeOnlyNamed", `import type { Foo } from './m'\nlet y: Foo`],
  ["inlineTypeAlias", `import { type Foo as Bar } from './m'\nlet y: Bar`],
  ["importEqAlias", `import m = require('./m')\nm.f()`],
  ["exportEqAlias", `export = Foo\ninterface Foo { x: number }`],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n)
  for (const r of (res.relationships as any[])) if (["calls","references","uses","imports"].includes(r.type)) console.log("  ", r.type, JSON.stringify(r.target), JSON.stringify(r.metadata))
}
