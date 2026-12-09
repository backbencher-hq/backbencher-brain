import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); const t = JSON.parse(r.content.map((c: any) => c.text).join("\n")); return t.data ?? t }
const scope = { scope: "module", target: "lib/features/wallet" }, size = 25
const total = (await ask({ maxNodes: size, offset: 0, ...scope })).totalNodesAvailable
const rows: any[] = []
for (const off of [total - 75, total - 50, total - 25, total]) {
  const a = await ask({ maxNodes: size, offset: Math.max(0, off), ...scope })
  rows.push({ off: Math.max(0, off), returned: a.nodes.length, next: a.considered.page.nextOffset, orig: a.truncation.originalNodes, cascade: a.considered.ownerCascade.nodesAdded })
}
console.log(JSON.stringify({ total, size, rows }, null, 1))
process.exit(0)
