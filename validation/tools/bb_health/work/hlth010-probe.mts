// HLTH-010: are the documented `paths` bounds enforced by the HANDLER, or only
// by the MCP validator? The validator is one door; createToolHandlers() is
// reachable directly (gates, CLI tool path, in-process callers).
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../../../src/mcp/tool-registry"
import { validateToolArguments } from "../../../../src/mcp/tool-validation"

const root = mkdtempSync(path.join(tmpdir(), "bb-hlth010-"))
mkdirSync(path.join(root, "src"), { recursive: true })
for (let i = 0; i < 8; i++) writeFileSync(path.join(root, "src", `f${i}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})
const h: any = createToolHandlers().bb_health
const ctx = { projectPath: root, projectId: pid }
const text = (r: any) => r.content.map((c: any) => c.text).join("\n")
const desc = PUBLIC_TOOL_DESCRIPTORS.find((d) => d.name === "bb_health")!

const cases = [
  { label: "empty list", args: { paths: [] } },
  { label: "duplicate", args: { paths: ["src/f0.ts", "src/f0.ts"] } },
  { label: "blank entry", args: { paths: ["   "] } },
  { label: "bare string", args: { paths: "src/f0.ts" } },
  { label: "escape", args: { paths: ["../outside.ts"] } },
  { label: "51 entries", args: { paths: Array.from({ length: 51 }, (_, i) => `src/g${i}.ts`) } },
]

for (const c of cases) {
  // (a) through the VALIDATOR — the MCP door
  let door: string
  try { validateToolArguments(desc, c.args); door = "accepted" } catch (e: any) { door = "REFUSED: " + String(e.message).slice(0, 70) }
  // (b) straight to the HANDLER — the direct door
  const r = await h(c.args, ctx)
  console.log(JSON.stringify({
    label: c.label,
    validator: door,
    handlerIsError: r.isError === true,
    handlerFirstLine: text(r).split("\n").find((l: string) => l.trim())?.slice(0, 100) ?? "",
    reportsScopedAnswer: /SCOPED ANSWER/.test(text(r)),
  }))
}
rmSync(path.dirname(BrainDatabase.getDbPath(pid as any)), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
