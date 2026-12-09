// VIZ-004: after a BYTE-BUDGET cut, does following the cursor lose or repeat nodes?
// The defective answer said returnedNodes:2000 / data.nodes:64 / nextOffset:2000, so a
// caller resuming at 2000 skipped the 1,936 nodes it never received. The correct
// behaviour is to resume where delivery stopped.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); return JSON.parse(r.content.map((c: any) => c.text).join("\n")) }
const seen: string[] = []
const seenAt = new Map<string, number[]>()
const pages: any[] = []
let offset: number | null = 0
for (let i = 0; i < 6 && offset !== null; i++) {
  const a = await ask({ maxNodes: 2000, offset })
  const d = a.data, sm = a.summary
  pages.push({ offset, delivered: d.nodes.length, claimed: sm.returnedNodes, next: sm.nextOffset, cut: sm.byteBudgetExhausted === true })
  for (const n of d.nodes) { seen.push(n.id); if (!seenAt.has(n.id)) seenAt.set(n.id, []); seenAt.get(n.id)!.push(offset as number) }
  offset = sm.nextOffset
}
const repeats = [...seenAt.entries()].filter(([, o]) => o.length > 1)
console.log(JSON.stringify({
  pages,
  totalDelivered: seen.length,
  unique: new Set(seen).size,
  repeats: repeats.length,
  repeatSample: repeats.slice(0, 2),
  everyPageClaimsWhatItDelivers: pages.every((p) => p.delivered === p.claimed),
  verdict: repeats.length === 0 && pages.every((p) => p.delivered === p.claimed) ? "GREEN" : "RED",
}, null, 1))
process.exit(0)
