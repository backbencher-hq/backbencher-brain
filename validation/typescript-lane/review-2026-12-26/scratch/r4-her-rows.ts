import { run } from "./probe"
const src = `interface B<T> { b: T }\ninterface Widget { w: number }\ninterface A extends B<Widget> { m(): void }`
const { res } = await run(src, "t.ts")
for (const r of res.relationships as any[]) if (/^(references|uses)$/.test(r.type)) console.log(r.type, r.source, "->", r.target, JSON.stringify(r.metadata))
