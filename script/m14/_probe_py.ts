import { parseFile } from "../../src/ast/pool-worker"
const r = await parseFile("<corpus-root>/mcp/backbencher-brain/script/m29/wave-fixtures/python/main.py", "<corpus-root>/mcp/backbencher-brain/script/m29/wave-fixtures/python")
console.log(Object.keys(r as any))
console.log(JSON.stringify((r as any).relationships?.slice(0,4), null, 1))
