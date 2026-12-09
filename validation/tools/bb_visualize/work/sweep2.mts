// SWEEP part 2 — adversarial edges, hunting for NEW defects.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); if (r.isError) return { err: r.content.map((c: any) => c.text).join("\n") }; return JSON.parse(r.content.map((c: any) => c.text).join("\n")) }
const out: any[] = []
const probe = async (label: string, args: any) => { const a = await ask(args); out.push({ label, args, err: a.err ?? null, summary: a.err ? null : { total: a.summary.totalNodesAvailable, returned: a.summary.returnedNodes, next: a.summary.nextOffset, page: a.summary.page, absent: a.summary.declaredAbsent }, trunc: a.err ? null : a.data.truncation }) }

// 1. declaredAbsent AND a cursor at the same time — can a caller be told both "nothing"
//    and "there is more"?
await probe("offset exactly at total", { maxNodes: 10, offset: 999999 })
// 2. totalNodesAvailable === 0 but nextOffset non-null?
// 3. A page whose window is bigger than the remaining scope at large maxNodes.
await probe("maxNodes=2000 on a small module", { maxNodes: 2000, scope: "module", target: "lib/features/wallet" })
// 4. symbolKinds that exclude every symbol in a scope.
await probe("kind filter empties a file scope", { maxNodes: 10, scope: "file", target: "pubspec.yaml", symbolKinds: ["class"] })
// 5. relationshipTypes that exist but no edge in this scope.
await probe("reltype filter on a scope with no such edge", { maxNodes: 10, scope: "file", target: "pubspec.yaml", relationshipTypes: ["calls"] })
// 6. includeTests=false with excludePatterns that already removed everything.
await probe("both noise rules", { maxNodes: 10, excludePatterns: ["lib"], includeTests: false })

const anomalies: any[] = []
for (const r of out) {
  if (r.err) continue
  const s = r.summary
  if (s.absent && s.next !== null) anomalies.push({ label: r.label, why: "declaredAbsent AND nextOffset non-null", s })
  if (s.total === 0 && s.next !== null) anomalies.push({ label: r.label, why: "total 0 but a cursor exists", s })
  if (s.returned === 0 && !s.absent) anomalies.push({ label: r.label, why: "zero nodes but not declared absent", s })
  if (s.page && s.page.returned !== s.returned) anomalies.push({ label: r.label, why: "page.returned != returned", s })
  if (r.trunc && r.trunc.totalNodesAvailable !== s.total) anomalies.push({ label: r.label, why: "truncation.total != summary.total", s })
}
console.log(JSON.stringify({ probes: out.map((r) => ({ label: r.label, err: r.err?.slice(0, 60) ?? null, total: r.summary?.total, returned: r.summary?.returned, next: r.summary?.next, absent: r.summary?.absent })), anomalies }, null, 1))
process.exit(anomalies.length === 0 ? 0 : 1)
