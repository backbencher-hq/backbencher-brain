import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const base = "/home/ishaq2321/mcp/backbencher-brain/validation/m14/fixtures/vue"
const r: any = await parseFile(base+"/builtin-pascal-spelling.vue", base)
console.log("symbols:", r.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(", "))
