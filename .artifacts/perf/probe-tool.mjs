// Time createToolHandlers() + handler call in the compiled dist, split by phase.
import { createToolHandlers } from "<corpus-root>/mcp/backbencher-brain/dist/tool-handlers-F3QKFQSC.js"
const t0 = performance.now()
const handlers = createToolHandlers()
const t1 = performance.now()
console.log("createToolHandlers ms", (t1 - t0).toFixed(0))
const args = JSON.parse(process.argv[2])
const root = process.argv[3]
const { getProjectId } = await import("<corpus-root>/mcp/backbencher-brain/dist/chunk-YZMJSEWS.js")
const tool = process.argv[4] || "bb_edit"
const a = performance.now()
const r = await handlers[tool](args, { projectPath: root, projectId: getProjectId(root) })
console.log(tool, "handler ms", (performance.now() - a).toFixed(0))
console.log("isError", r.isError, "bytes", r.content.map(c=>c.text).join("").length)
