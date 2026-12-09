import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
for (const off of [0, 1000, 10000, 100000, 200000]) {
  const t = Date.now()
  const r = await h({ format: "json", maxNodes: 10, offset: off }, ctx)
  const top = JSON.parse(r.content.map((c: any) => c.text).join("\n"))
  const d = top.data
  console.log(JSON.stringify({ offset: off, ms: Date.now() - t, orig: d.truncation.originalNodes, ret: d.nodes.length, next: d.considered.page.nextOffset }))
}
process.exit(0)
