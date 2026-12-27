import { run } from "./probe"
for (const [n, src] of [
  ["namedAlias", `import { basename as pb } from './path'\nexport function f(p: string){ return pb(p) }`],
  ["default", `import def from './m'\ndef()`],
  ["namespace", `import * as ns from './m'\nns.f()`],
  ["requireEq", `import m = require('./m')\nm.f()`],
  ["pathAlias", `import { f } from '@/lib/f'\nf()`],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n, JSON.stringify((res as any).imports))
}
