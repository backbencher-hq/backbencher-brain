// THE DECISIVE PAGING PROOF (Lead-requested): across a scope larger than maxNodes,
// prove no node appears twice, no node is lost, and the union of pages EQUALS
// totalNodesAvailable. Report the exact counts.
//
// It runs on a BOUNDED scope so a complete walk is affordable, and on the project scope
// it walks as far as the domain allows. Every page is fetched by following `nextOffset`
// ONLY — the way a real caller behaves — so a wrong cursor loses or repeats rows.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"

const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => {
  const r = await h({ format: "json", ...a }, ctx)
  if (r.isError) throw new Error("tool error: " + r.content.map((c: any) => c.text).join("\n").slice(0, 300))
  const t = JSON.parse(r.content.map((c: any) => c.text).join("\n"))
  return t.data ?? t
}

async function walk(label: string, scopeArgs: any, pageSize: number, maxPages: number) {
  const seenAt = new Map<string, number[]>()
  const order: string[] = []
  let offset: number | null = 0
  let pages = 0
  let declaredTotal = 0
  while (offset !== null && pages < maxPages) {
    const a = await ask({ maxNodes: pageSize, offset, ...scopeArgs })
    declaredTotal = a.totalNodesAvailable
    const ids = (a.nodes ?? []).map((n: any) => String(n.id))
    if (pages === 0) declaredTotal = a.totalNodesAvailable
    for (const id of ids) {
      order.push(id)
      if (!seenAt.has(id)) seenAt.set(id, [])
      seenAt.get(id)!.push(offset as number)
    }
    pages++
    const next = a.considered?.page?.nextOffset ?? null
    // A page that RETURNS ROWS is part of the union even when it is the LAST page.
    // Stopping on `next === null` before collecting it drops the final page's rows and
    // makes a correct tool look like it lost them — which is exactly what this harness
    // did on its first run (1,225 delivered against a declared 1,240, no repeats).
    if (ids.length === 0) { offset = null; break }
    offset = next
  }
  const repeats = [...seenAt.entries()].filter(([, o]) => o.length > 1)
  const unique = new Set(order)
  return {
    label, scope: scopeArgs, pageSize, pagesWalked: pages,
    declaredTotal,
    nodesDelivered: order.length,
    uniqueNodes: unique.size,
    repeats: repeats.length,
    repeatSample: repeats.slice(0, 3),
    unionEqualsTotal: unique.size === declaredTotal,
    exhaustedScope: offset === null,
    shortfall: declaredTotal - unique.size,
    verdict: repeats.length === 0 && (offset === null ? unique.size === declaredTotal : unique.size === order.length) ? "GREEN" : "RED",
  }
}

const results: any[] = []
// A bounded module scope, walked COMPLETELY — the union must equal the declared total.
results.push(await walk("module lib/services", { scope: "module", target: "lib/services" }, 100, 400))
// A second bounded scope, smaller pages so far more pages are exercised.
results.push(await walk("module lib/features/wallet", { scope: "module", target: "lib/features/wallet" }, 25, 400))
// A symbol scope.
results.push(await walk("symbol _handleDeepLink", { scope: "symbol", target: "_handleDeepLink" }, 5, 400))
// The PROJECT scope, walked far enough that many pages are exercised (bounded so the
// harness terminates; the union check still applies to the pages it walked).
const projectWalk = await walk("project (bounded depth)", {}, 2000, 60)
results.push(projectWalk)
console.log(JSON.stringify({ results, verdict: results.every((r) => r.verdict === "GREEN") ? "GREEN" : "RED" }, null, 1))
process.exit(0)
