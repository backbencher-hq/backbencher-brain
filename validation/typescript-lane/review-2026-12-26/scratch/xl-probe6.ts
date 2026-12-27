import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
async function facts(name: string, src: string, filePath = "src/a.ts") {
  const t: any = await ASTEngine.parseTree(filePath, src)
  const f = extractBridgeFacts({ language: "typescript", filePath, content: src, tree: t.tree.rootNode })
  console.log("==", name, JSON.stringify(f.map((x: any) => ({ m: x.mechanism, r: x.role, to: x.to?.name }))))
}
await facts("dynamic import", `export async function load(){ const m = await import('./tool.py'); return m }`)
await facts("dynamic import expr", `const p = import('./lib/worker.ts')\nexport { p }`)
await facts("export from", `export { formatUser } from './util'\nexport * from './util2'`)
await facts("reexport default", `export { default } from './m'`)
