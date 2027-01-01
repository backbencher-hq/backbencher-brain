import { run } from "./probe"
const src = `export function f() { return { m() { return 1 }, n: 2 } }`
const { res } = await run(src, "t.ts")
for (const s of res.symbols as any[]) console.log(s.kind, s.name, JSON.stringify({ owner: s.metadata?.ownerName ?? s.ownerName ?? null, meta: Object.keys(s.metadata ?? {}) }).slice(0,140))
