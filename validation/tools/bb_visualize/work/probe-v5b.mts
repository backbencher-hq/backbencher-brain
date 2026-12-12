import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"

const root = mkdtempSync(path.join(tmpdir(), "v5probe2-"))
const write = (rel: string, body: string) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), body) }
write("src/api/handlers.ts", "import { parse } from './parse'\nexport function handleRequest(): string { return parse() }\nexport function unusedHelper(): string { return 'unused' }\n")
write("src/api/parse.ts", "export function parse(): string { return 'x' }\n")
write("src/util/edit_distance.ts", "export function editDistance(): number { return 1 }\n")
write("src/utilities/format_helpers.ts", "export function formatHelper(): number { return 2 }\n")
write("vendor/lib.ts", "export function vendoredThing(): number { return 3 }\n")
write("test/app.test.ts", "export function testApp(): number { return 4 }\n")
write("src/pricing.py", "def discount(rate):\n    return rate\n")
const projectId = getProjectId(root)
await indexProjectParallel(projectId, root, {})
const handlers = createToolHandlers() as any
const ctx = { projectPath: root, projectId }
const run = async (a: any) => { const r = JSON.parse((await handlers.bb_visualize({ format: "json", ...a }, ctx)).content[0].text); return { summary: r.summary, data: r.data } }

const seen: string[] = []
for (const off of [0, 2, 4, 6, 8, 10]) {
  const p = await run({ maxNodes: 2, offset: off })
  const f = { ...p.data, ...p.summary }
  const names = (f.nodes || []).map((n: any) => n.name + "@" + (n.filePath||"").split("/").pop() + ":" + n.line)
  seen.push(...names)
  const sel = f.considered?.nodeSelection ?? ""
  console.log(`off=${off} n=${names.length} total=${f.totalNodesAvailable} original=${f.originalNodes} next=${f.considered?.page?.nextOffset} [${names.join(", ")}]`)
}
console.log("\nUNION of pages:", seen.length, "distinct:", new Set(seen).size)
console.log("union:", seen.join(", "))





// Print gravity for every symbol in the project scope, to test the TIE hypothesis.
const wide = await run({ scope: "project", maxNodes: 40 })
const wf: any = { ...wide.data, ...wide.summary }
console.log("PROJ ORDER (wide, maxNodes=40):")
for (const [i, n] of (wf.nodes || []).entries()) {
  console.log(`  ${i}: ${n.name}@${(n.filePath||"").split("/").pop()}:${n.line} gravity=${n.gravity}`)
}
