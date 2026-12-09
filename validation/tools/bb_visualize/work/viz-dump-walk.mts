import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); const t = JSON.parse(r.content.map((c: any) => c.text).join("\n")); return t.data ?? t }
const scope = { scope: "module", target: "lib/features/wallet" }, size = 25
let offset: number | null = 0, pages = 0
const rows: any[] = []
let total = 0
while (offset !== null && pages < 60) {
  const a = await ask({ maxNodes: size, offset, ...scope })
  total = a.totalNodesAvailable
  const n = a.nodes.length
  const next = a.considered?.page?.nextOffset ?? null
  rows.push({ off: offset, n, next, orig: a.truncation.originalNodes })
  pages++
  if (n === 0) break
  offset = next
}
console.log(JSON.stringify({ total, size, pages, delivered: rows.reduce((s, r) => s + r.n, 0), badTransition: rows.filter((r, i) => i > 0 && rows[i-1].next !== r.off), rows: rows.slice(-6) }, null, 1))
process.exit(0)
