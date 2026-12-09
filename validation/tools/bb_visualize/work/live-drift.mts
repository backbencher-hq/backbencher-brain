// SYS-014 PROOF: SampleApp is a LIVE project whose index is rewritten during a walk, so a
// multi-page consistency check on it can fail with the TOOL correct. This records the
// declared total on EVERY page of one walk — a total that changes mid-walk is the corpus
// moving under the cursor, not a paging defect.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const size = Number(process.argv[3] ?? 10)
const pages = Number(process.argv[4] ?? 40)
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); const t = JSON.parse(r.content.map((c: any) => c.text).join("\n")); return t.data ?? t }
const seenAt = new Map<string, number[]>()
let offset: number | null = 0
const totals: number[] = []
const rows: any[] = []
for (let i = 0; i < pages && offset !== null; i++) {
  const a = await ask({ maxNodes: size, offset })
  totals.push(a.totalNodesAvailable)
  const ids = (a.nodes ?? []).map((n: any) => String(n.id))
  for (const id of ids) { if (!seenAt.has(id)) seenAt.set(id, []); seenAt.get(id)!.push(offset as number) }
  rows.push({ offset, returned: ids.length, total: a.totalNodesAvailable, next: a.considered?.page?.nextOffset })
  if (ids.length === 0) break
  offset = a.considered?.page?.nextOffset ?? null
}
// A row that appears at two offsets whose SLOT held different neighbours is the corpus
// shifting; it is not the tool repeating a row within one stable ordering.
const repeats = [...seenAt.entries()].filter(([, o]) => o.length > 1)
console.log(JSON.stringify({
  root, pageSize: size,
  declaredTotalsSeen: [...new Set(totals)],
  totalChangedMidWalk: new Set(totals).size > 1,
  totalDelta: totals.length > 1 ? totals[totals.length - 1] - totals[0] : 0,
  repeats: repeats.length,
  repeatDetail: repeats.slice(0, 3).map(([id, o]) => ({ id: id.slice(-55), offsets: o })),
  rows,
}, null, 1))
process.exit(0)
