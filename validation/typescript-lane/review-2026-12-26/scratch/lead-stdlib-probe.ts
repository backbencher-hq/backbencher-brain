import { run } from "./probe"
const { res } = await run(`import { join } from 'path'\nexport function f(a: string, b: string) { return join(a, b) }`)
for (const r of res.relationships as any[]) console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
