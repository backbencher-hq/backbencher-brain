// VIZ-003: the end-of-scope cursor, tested AT the boundary rather than by walking there.
// The defect as filed: `moreRowsExist` was gated on the FETCH being full, so an answer
// declared `nextOffset: null` ("last page") while a later offset still returned nodes.
// The boundary is `total - k` for small k, so we probe it directly.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const size = Number(process.argv[3] ?? 15)
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const q = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); const t = JSON.parse(r.content.map((c: any) => c.text).join("\n")); return t.data ?? t }
const total = (await q({ maxNodes: size })).totalNodesAvailable
const probes: any[] = []
// Every offset in the final window, plus one page past the end.
for (const off of [total - size * 2, total - size, total - 1, total, total + size]) {
  const o = Math.max(0, off)
  const a = await q({ maxNodes: size, offset: o })
  probes.push({ offset: o, returned: a.nodes.length, nextOffset: a.considered.page.nextOffset, declaredAbsent: a.declaredAbsent, absenceNote: String(a.absenceNote ?? "").slice(0, 90) })
}
console.log(JSON.stringify({ total, size, probes }, null, 1))
process.exit(0)
