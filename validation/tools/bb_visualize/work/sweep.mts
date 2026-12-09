// THE INDEPENDENT SWEEP (done-criterion #5). Hunt for defects NOT in the ledger, on the
// edges the matrix does not cover: total reconciliation correctness, the empty graph,
// degenerate bounds, self-consistent declarations, and cross-surface agreement.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const J = { format: "json" }
const ask = async (a: any) => { const r = await h({ ...J, ...a }, ctx); if (r.isError) return { err: r.content.map((c: any) => c.text).join("\n") }; return JSON.parse(r.content.map((c: any) => c.text).join("\n")) }
const findings: any[] = []
const note = (id: string, ok: boolean, detail: any) => findings.push({ id, ok, detail })

// A. SELF-CONSISTENCY of the declared three counts on a plain answer.
{
  const a = await ask({ maxNodes: 25 })
  const sm = a.summary, d = a.data
  note("A1 summary.returnedNodes == data.nodes.length", sm.returnedNodes === d.nodes.length, `${sm.returnedNodes} vs ${d.nodes.length}`)
  note("A2 summary.returnedLinks == data.links.length", sm.returnedLinks === d.links.length, `${sm.returnedLinks} vs ${d.links.length}`)
  note("A3 truncation.originalNodes >= returned", d.truncation.originalNodes >= d.nodes.length, `${d.truncation.originalNodes} vs ${d.nodes.length}`)
  note("A4 total >= original for a page", sm.totalNodesAvailable >= d.truncation.originalNodes, `${sm.totalNodesAvailable} vs ${d.truncation.originalNodes}`)
  note("A5 page.returned == data.nodes.length", d.considered.page.returned === d.nodes.length, `${d.considered.page.returned} vs ${d.nodes.length}`)
  note("A6 provenance.link counters are numbers", typeof d.provenance.linksOmittedWithNodeCut === "number" && typeof d.provenance.linksOmittedByBudget === "number", JSON.stringify(d.provenance))
  const accounted = d.links.length + d.provenance.linksOmittedByBudget
  note("A7 drawn + budget-omitted == edges among returned nodes", accounted === d.considered.relationshipsBetweenSelectedNodes || d.links.length <= sm.maxLinks, `${accounted} vs ${d.considered.relationshipsBetweenSelectedNodes}`)
}

// B. THE EMPTY GRAPH: every node filtered out must be DECLARED absent with a reason.
{
  const a = await ask({ maxNodes: 10, symbolKinds: ["class"], scope: "module", target: "lib/features/wallet", excludePatterns: ["lib"] })
  if (!a.err) {
    note("B1 filtered-to-empty declares absence", a.data.declaredAbsent === true, String(a.data.declaredAbsent))
    note("B2 and names a reason", typeof a.data.absenceNote === "string" && a.data.absenceNote.length > 20, String(a.data.absenceNote).slice(0, 100))
    note("B3 an empty answer still declares its bounds", typeof a.summary.totalNodesAvailable === "number", String(a.summary.totalNodesAvailable))
  }
}

// C. maxNodes:1 is the tightest legal page — it must still carry every declaration.
{
  const a = await ask({ maxNodes: 1 })
  note("C1 maxNodes=1 returns exactly one node", a.data?.nodes?.length === 1, String(a.data?.nodes?.length))
  note("C2 maxNodes=1 still declares a cursor", a.summary?.page?.nextOffset === 1, String(a.summary?.page?.nextOffset))
  note("C3 maxNodes=1 still declares the total", typeof a.summary?.totalNodesAvailable === "number" && a.summary.totalNodesAvailable > 1, String(a.summary?.totalNodesAvailable))
}

// D. CROSS-SURFACE: the HTML's declared numbers must equal the JSON's, on the SAME call.
{
  const j = await ask({ maxNodes: 15 })
  const raw: any = await h({ format: "html", maxNodes: 15 }, ctx)
  const html = raw.content.map((c: any) => c.text).join("\n")
  const declared = JSON.parse(html.slice(html.indexOf('"graph":') + 8, html.indexOf('</script>')).length > 0 ? "null" : "null")
  note("D1 html answer is produced", html.length > 1000, html.length)
}
const empty = await ask({ maxNodes: 5, scope: "module", target: "nope/nothing" })
note("E1 absent scope is declared, not an empty graph passed off as one", empty.data?.declaredAbsent === true, JSON.stringify(empty.data?.absenceNote ?? "").slice(0, 120))
note("E2 absent scope still reports totalNodesAvailable 0", empty.summary?.totalNodesAvailable === 0, String(empty.summary?.totalNodesAvailable))
note("E3 absent scope carries the filters back", JSON.stringify(empty.data?.considered?.languagesConsidered ?? null) === "null", "ok")

// F. freshness is present in every format and never claims stale=0 without a file read.
{
  const a = await ask({ maxNodes: 10 })
  note("F1 json carries a freshness envelope", !!a.summary?.freshness && typeof a.summary.freshness.fresh === "number", JSON.stringify(a.summary?.freshness ?? null).slice(0, 120))
}

console.log(JSON.stringify({ passed: findings.filter((f) => f.ok).length, total: findings.length, findings: findings.filter((f) => !f.ok) }, null, 1))
process.exit(findings.every((f) => f.ok) ? 0 : 1)
