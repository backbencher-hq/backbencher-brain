import { parseFile } from "<corpus-root>/mcp/backbencher-brain/src/ast/pool-worker.ts"
const r = await parseFile("<corpus-root>/bb_tests/repositories/cython/docs/examples/userguide/wrapping_CPlusPlus/Rectangle.cpp", "<corpus-root>/bb_tests/repositories", { language: "cpp", projectIndex: undefined })
const syms=r.symbols||[]
console.log("  symbols:", syms.length, "| first:", syms.slice(0,6).map(s=>s.name).join(","), "| rels:", (r.relationships||[]).length)
