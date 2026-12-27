import { run } from "./probe"
const src = `import { isArray } from './types'\nimport { helper } from '@vue/shared'\nexport function f(x: unknown) { return isArray(x) }`
const { res } = await run(src, "probe.ts")
for (const r of res.relationships as any[]) console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata ?? {}).slice(0,220))
