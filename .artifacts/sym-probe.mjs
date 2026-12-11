import { parseFile } from "<corpus-root>/mcp/backbencher-brain/src/ast/pool-worker.ts"
const t0 = Date.now()
const r = await parseFile("<corpus-root>/bb_tests/repositories/usethis/inst/templates/code.cpp", "<corpus-root>/bb_tests/repositories", { language: "cpp" })
console.log("symbols:", (r.symbols||[]).length, "ms:", Date.now()-t0)
console.log((r.symbols||[]).slice(0,10).map(s=>s.name).join(", "))
