// VIZ-009: the declared total is counted with MIS-ORDERED bind parameters whenever a
// SCOPE predicate is combined with a language or kind filter. The SQL orders the
// placeholders `${where}${lang.where}${kind.where}` (scope FIRST) but binds
// `...lang.params, ...kind.params, ...params` (scope LAST), so each value lands in
// another predicate's slot.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); if (r.isError) return { err: r.content.map((c: any) => c.text).join("\n") }; return JSON.parse(r.content.map((c: any) => c.text).join("\n")) }
const rows: any[] = []
// Each case combines a scope predicate with kind/language filters, and compares the
// DECLARED total against the nodes the same call actually returns.
for (const [label, args] of [
  ["file + symbolKinds", { scope: "file", target: "pubspec.yaml", symbolKinds: ["class"], maxNodes: 50 }],
  ["file + languages", { scope: "file", target: "pubspec.yaml", languages: ["yaml"], maxNodes: 50 }],
  ["file only (control)", { scope: "file", target: "pubspec.yaml", maxNodes: 50 }],
  ["module + symbolKinds", { scope: "module", target: "lib/features/wallet", symbolKinds: ["class"], maxNodes: 50 }],
  ["module only (control)", { scope: "module", target: "lib/features/wallet", maxNodes: 50 }],
  ["module + languages", { scope: "module", target: "lib/features/wallet", languages: ["dart"], maxNodes: 50 }],
  ["symbol + symbolKinds", { scope: "symbol", target: "build", symbolKinds: ["method"], maxNodes: 50 }],
] as Array<[string, any]>) {
  const a = await ask(args)
  rows.push({ label, err: a.err?.slice(0, 60) ?? null, declaredTotal: a.summary?.totalNodesAvailable, returned: a.summary?.returnedNodes, actual: a.data?.nodes?.length, recon: a.summary?.page?.totalReconciliation })
}
// The invariant: a page can never return MORE nodes than the declared total.
const violations = rows.filter((r) => !r.err && typeof r.declaredTotal === "number" && r.actual > r.declaredTotal)
console.log(JSON.stringify({ rows, violations: violations.map((v) => ({ label: v.label, declaredTotal: v.declaredTotal, returned: v.actual })), verdict: violations.length === 0 ? "GREEN" : "RED" }, null, 1))
process.exit(violations.length === 0 ? 0 : 1)
