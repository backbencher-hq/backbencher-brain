const { ASTEngine } = await import("../src/ast/engine.ts")
const pi = await import("../src/ast/project-index")
const { resolveWasmAsset } = await import("../src/util/wasm")
const fs = await import("node:fs"), path = await import("node:path")
const D = "<corpus-root>/bb_tests/repositories/duckdb"
const files: string[] = []
const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true }) as any[]) {
  if (e.isDirectory()) { if (![".git","node_modules","build"].includes(e.name)) walk(path.join(d,e.name)) }
  else if (e.isFile() && /\.(cpp|hpp|cc|h)$/.test(e.name)) files.push(path.join(d,e.name)) } }
walk(D)
const wasm = resolveWasmAsset("tree-sitter-cpp/tree-sitter-cpp.wasm")
const idx = await pi.buildProjectIndexStreaming(wasm as any, files, pi.CPP_DECLARATION_SPEC, undefined, { complete: true })
let retargeted = 0, std = 0, other = 0, inconsistent = 0
const ex: string[] = []
for (const f of files.slice(0, 900)) {
  const src = fs.readFileSync(f, "utf8")
  const r: any = await ASTEngine.parseFile(f, src, { projectRoot: D, projectIndex: idx } as any)
  for (const rel of r.relationships ?? []) {
    if (rel.type !== "imports") continue
    const spec = String(rel.metadata?.specifier ?? ""), tgt = String(rel.target ?? "")
    if (!spec || spec === tgt) continue
    retargeted++
    // Sanity: the target must be the stem of the specifier and no longer a path.
    if (tgt.includes("/") || tgt.includes(".")) inconsistent++
    if (/^(vector|atomic|unordered_map|bitset|deque|memory|string|map|set|optional|variant)$/.test(tgt)) { std++; if (ex.length<5) ex.push(`${spec} -> ${tgt}`) }
    else other++
  }
}
console.log(`angle includes RETARGETED after the guard: ${retargeted}  (was 76 before the guard)`)
console.log(`  to a standard-header name (must be 0): ${std}`)
console.log(`  to a genuinely project header name   : ${other}`)
console.log(`  target still path-shaped (must be 0) : ${inconsistent}`)
if (ex.length) console.log("  LEAKS:", ex.join(" | "))
