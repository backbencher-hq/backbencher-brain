import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const BASE = path.join(ROOT, "validation/tools/bb_patterns/work/patt024-dbgfix")
const DATA = path.join(ROOT, "validation/tools/bb_patterns/work/patt024-dbgdata")
rmSync(BASE, { recursive: true, force: true }); rmSync(DATA, { recursive: true, force: true })
mkdirSync(path.join(BASE, "src"), { recursive: true }); mkdirSync(DATA, { recursive: true })
writeFileSync(path.join(BASE, "src/target.ts"), "export function lonelyFeature() {\n  return 'x'\n}\n")
writeFileSync(path.join(BASE, "src/consumer.ts"), "// we may need lonelyFeature later, but nothing calls it\nexport function unrelated() {\n  return 1\n}\n")
writeFileSync(path.join(BASE, "package.json"), JSON.stringify({ name: "x", version: "1.0.0" }))
process.env.BB_DATA_DIR = DATA
const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
const pid = getProjectId(BASE)
await indexProjectParallel(pid, BASE, {})
const { handler } = await import(path.join(ROOT, "src/mcp/tools/bb_patterns/handler.ts"))
const res: any = await handler({ scope: "orphaned", limit: 200 } as any, { projectId: pid } as any)
const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
console.log("=== PROJECT", pid)
console.log(text.split("\n").filter((l: string) => /orphaned|target\.ts|scan:/.test(l)).slice(0, 12).join("\n"))
