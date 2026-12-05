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
const sample = files.filter((_,i)=>i%Math.max(1,Math.floor(files.length/300))===0).slice(0,300)
for (const whole of [false, true]) {
  const idx = await pi.buildProjectIndexStreaming(wasm as any, whole ? files : sample, pi.CPP_DECLARATION_SPEC, undefined, { complete: whole })
  console.log(`whole=${whole} complete=${idx.complete} typeKinds=${idx.typeKinds.size} symbolNames=${idx.symbolNames.size}`)
}
