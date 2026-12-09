import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = "<corpus-root>/mcp/backbencher-brain"
const h: any = createToolHandlers().bb_health
const ctx = { projectPath: root, projectId: getProjectId(root) }
const t = (r: any) => r.content.map((c: any) => c.text).join("\n")

for (const args of [{ sampleSize: 0 }, { sampleSize: -5 }, { sampleSize: 1.5 }, { sampleSize: "5" }]) {
  const r = await h(args, ctx)
  console.log(JSON.stringify({ args, isError: r.isError === true, firstLine: t(r).split("\n")[0].slice(0, 120) }))
}
// valid still works
const ok = await h({ sampleSize: 5 }, ctx)
console.log(JSON.stringify({ args: { sampleSize: 5 }, isError: ok.isError === true, line: t(ok).split("\n").find((l: string) => l.startsWith("freshness:"))?.slice(0, 120) }))
process.exit(0)
