import { run } from "./probe"
const src = `export const p = { a: 1 }\nexport type P = typeof p\nexport const q: typeof p = p`
const { res } = await run(src, "t.ts")
for (const r of res.relationships as any[]) if (r.type==="uses"||r.type==="references") console.log(r.type, `${r.source}->${r.target}`, JSON.stringify(r.metadata??{}).slice(0,120))
