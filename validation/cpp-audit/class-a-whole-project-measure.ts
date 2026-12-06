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
console.log(`WHOLE index: complete=${idx.complete} typeKinds=${idx.typeKinds.size} over ${files.length} files`)
// Find real angle includes in this project whose stem IS a type-like declaration.
const ANGLE = /#include\s*<([A-Za-z0-9_.\/-]+)>/g
let checked = 0, retargeted = 0, examples: string[] = []
for (const f of files.slice(0, 900)) {
  const src = fs.readFileSync(f, "utf8")
  for (const m of src.matchAll(ANGLE)) {
    checked++
    const spec = m[1]
    const stem = spec.slice(spec.lastIndexOf("/")+1).replace(/\.[^.]*$/, "")
    const kind = idx.typeKinds.get(stem)
    if (kind && ["class","struct","type","enum","union","interface","namespace","module"].includes(String(kind))) {
      retargeted++
      if (examples.length < 8) examples.push(`${spec} -> ${stem}  (kind=${kind})  <- ${path.relative(D,f)}`)
    }
  }
}
console.log(`angle includes checked: ${checked}`)
console.log(`RETARGETABLE by class A (stem is a type-like decl in THIS project): ${retargeted}`)
for (const e of examples) console.log("  " + e)
