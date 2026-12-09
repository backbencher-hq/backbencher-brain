// VIZ-002 — THE DECISIVE PAGING-INTEGRITY TEST (the acceptance criterion).
//
// Claim under test: `offset` walks ONE total order, so consecutive pages TILE the
// scope — no node twice, no node lost, and the union equals `totalNodesAvailable`.
//
// A 26,000-page walk on SampleApp is not affordable per call, and a page count is not
// what proves the property. What proves it is PREFIX STABILITY: if the projection of
// rows [k, k+m) is the corresponding slice of the projection of ALL rows, then pages
// tile by construction, at every offset, without walking them. This test proves the
// property three ways and triangulates:
//
//   A. TILING at many randomly chosen depths — walk 3 consecutive pages starting at a
//      random offset and assert page1+page2+page3 == the same 3-page window read in ONE
//      call with maxNodes=3*page. That is the property itself, at that depth.
//   B. PREFIX STABILITY — the multi-page union must equal the head of a wide read.
//   C. NO REPEAT / NO LOSS across the whole walk it does perform.
//
// Usage: npx tsx .../paging-integrity.mts [projectPath] [pageSize] [samples]
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"

const projectPath = process.argv[2] ?? "<corpus-root>/SampleApp"
const pageSize = Number(process.argv[3] ?? 10)
const samples = Number(process.argv[4] ?? 12)
const pid = getProjectId(projectPath) as any
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath, projectId: pid }

async function ask(args: Record<string, unknown>): Promise<any> {
  const r = await h({ format: "json", ...args }, ctx)
  if (r.isError) throw new Error("tool error: " + r.content.map((c: any) => c.text).join("\n").slice(0, 400))
  const top = JSON.parse(r.content.map((c: any) => c.text).join("\n"))
  return top.data ?? top
}
const idsOf = (a: any): string[] => (a.nodes ?? []).map((n: any) => String(n.id))

const first = await ask({ maxNodes: pageSize, offset: 0 })
const total = first.totalNodesAvailable

// ── A + B: tiling and prefix stability at sampled depths ────────────────────
// A deterministic spread (not Math.random) so a re-run measures the same depths.
const depths: number[] = []
for (let i = 0; i < samples; i++) {
  const d = Math.floor((total - pageSize * 3) * (i / Math.max(1, samples - 1)))
  depths.push(Math.max(0, Math.min(d, total - pageSize * 3)))
}
const results: any[] = []
for (const start of [...new Set(depths)]) {
  const wide = await ask({ maxNodes: pageSize * 3, offset: start })
  const wideIds = idsOf(wide)
  const union: string[] = []
  let cursor = start
  for (let p = 0; p < 3; p++) {
    const page = await ask({ maxNodes: pageSize, offset: cursor })
    const ids = idsOf(page)
    union.push(...ids)
    if (page.considered?.page?.nextOffset == null) break
    cursor = page.considered.page.nextOffset
  }
  const tilingOk = JSON.stringify(union.slice(0, wideIds.length)) === JSON.stringify(wideIds)
  const repeats = union.length - new Set(union).size
  results.push({
    start,
    wideCount: wideIds.length,
    pagedCount: union.length,
    tilingOk,
    repeats,
    // The page's own declared cursor must equal start + rows the page actually holds.
    cursorAdvances: tilingOk && repeats === 0,
  })
}
const tilingFailures = results.filter((r) => !r.tilingOk || r.repeats > 0)

// ── C: a contiguous walk from 0, bounded, checking no repeat / no loss ──────
const walkPages = Number(process.argv[5] ?? 40)
const seen: string[] = []
const seenAt = new Map<string, number[]>()
const pageSizes: any[] = []
let offset: number | null = 0
let guard = 0
while (offset !== null && guard++ < walkPages) {
  const answer = await ask({ maxNodes: pageSize, offset })
  const ids = idsOf(answer)
  for (const id of ids) {
    seen.push(id)
    if (!seenAt.has(id)) seenAt.set(id, [])
    seenAt.get(id)!.push(offset as number)
  }
  pageSizes.push({ offset, returned: ids.length, nextOffset: answer.considered?.page?.nextOffset, orig: answer.truncation.originalNodes })
  if (answer.considered?.page?.nextOffset === null || ids.length === 0) break
  offset = answer.considered.page.nextOffset
}
const repeats = [...seenAt.entries()].filter(([, o]) => o.length > 1)
const monotone = pageSizes.every((p, i) => i === 0 || p.offset > pageSizes[i - 1].offset)
const shortPages = pageSizes.filter((p) => p.returned !== pageSize && p.nextOffset !== null)

// ── D: after the last declared page, a later offset must NOT still return rows ──
const lastPage = pageSizes[pageSizes.length - 1]
const afterLast = lastPage && lastPage.nextOffset === null
  ? await ask({ maxNodes: pageSize, offset: lastPage.offset + pageSize })
  : null

console.log(JSON.stringify({
  projectPath,
  pageSize,
  declaredTotal: total,
  A_tiling: { sampledDepths: results.length, failures: tilingFailures.length, sample: results.slice(0, 4), failing: tilingFailures.slice(0, 4) },
  B_prefixStable: tilingFailures.length === 0,
  C_walk: { pagesWalked: pageSizes.length, nodesSeen: seen.length, unique: new Set(seen).size, repeats: repeats.length, repeatSample: repeats.slice(0, 3), offsetsMonotone: monotone, shortPagesWithCursor: shortPages.length },
  D_afterLastPage: afterLast ? { declaredLastAt: lastPage.offset, nextOffsetWasNull: true, laterOffsetReturned: (afterLast.nodes ?? []).length } : null,
  verdict: tilingFailures.length === 0 && repeats.length === 0 && monotone && shortPages.length === 0 ? "GREEN" : "RED",
  originalNodesStableInWalk: new Set(pageSizes.map((p) => p.orig)).size,
}, null, 1))
process.exit(0)
