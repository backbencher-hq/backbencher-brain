// default alias `import { default as X } from '@/lib/f'` + ambiguity declines
import { run, dump } from "./probe"
for (const [n, src] of [
  ["defaultAlias", `import { default as X } from './m'\nX()`],
  ["starReexportDefault", `export { default as X } from './m'`],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n)
  for (const r of (res.relationships as any[])) if (["calls","references","uses","imports","exports"].includes(r.type)) console.log("  ", r.type, JSON.stringify(r.target), JSON.stringify(r.metadata))
}
