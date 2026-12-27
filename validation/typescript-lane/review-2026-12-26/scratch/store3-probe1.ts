import { run, dump } from "./probe"
for (const [n, src] of [
  ["aliasTypePos", `import { Foo as Bar } from './m'\nexport function f(x: Bar): Bar { return x }`],
  ["namedTypePos", `import { Foo } from './m'\nexport function f(x: Foo): Foo { return x }`],
  ["aliasCall", `import { helper as h } from './m'\nexport function f(){ return h() }`],
  ["pkgDefault", `import lib from 'lodash'\nlib.map([])`],
  ["pkgNamed", `import { map } from 'lodash'\nmap([])`],
  ["pkgNamespace", `import * as R from 'ramda'\nR.map([])`],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n)
  for (const r of (res.relationships as any[])) if (["calls","references","uses","instantiates","imports"].includes(r.type)) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
