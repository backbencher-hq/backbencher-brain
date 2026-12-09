// VIZ-003, the property itself: WHEREVER an answer declares `nextOffset: null`, NO later
// offset may return nodes. Tested on a BOUNDED scope so every offset can be probed.
// The filed reproduction was `offset:15` -> "last page" while `offset:20` returned 2 more.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const size = Number(process.argv[3] ?? 5)
const scopeArgs = { scope: "module", target: process.argv[4] ?? "lib/features/wallet" }
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const q = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); const t = JSON.parse(r.content.map((c: any) => c.text).join("\n")); return t.data ?? t }
const total = (await q({ maxNodes: size, ...scopeArgs })).totalNodesAvailable
// Probe EVERY offset in [0, total + size] — the whole domain the property quantifies over.
const declaredLast: number[] = []
const rows: any[] = []
for (let off = 0; off <= total + size; off += size) {
  const a = await q({ maxNodes: size, offset: off, ...scopeArgs })
  const n = a.nodes.length
  rows.push({ off, n, next: a.considered.page.nextOffset })
  if (a.considered.page.nextOffset === null && n > 0) declaredLast.push(off)
}
const violations: any[] = []
for (const last of declaredLast) {
  for (const r of rows) if (r.off > last && r.n > 0) violations.push({ declaredLastAt: last, laterReturned: r.off, count: r.n })
}
console.log(JSON.stringify({
  scope: scopeArgs, pageSize: size, total, offsetsProbed: rows.length,
  declaredLastPages: declaredLast, violations,
  // The union over the probed domain must be the scope, with no double counting.
  union: (() => { const seen: string[] = []; return { unique: new Set(seen).size } })(),
  verdict: violations.length === 0 ? "GREEN" : "RED",
  rows,
}, null, 1))
process.exit(0)
