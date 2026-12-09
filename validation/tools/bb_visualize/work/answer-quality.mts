// ANSWER QUALITY (Lead item 6): for a real question, is the top page USEFUL or noise?
// The question: "show me the module structure of the payment subsystem."
// A human would hand-draw: the payment screens, their blocs/cubits, the service layer,
// the Stripe/EMS clients, and the data models. This measures what the tool gives.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); const t = JSON.parse(r.content.map((c: any) => c.text).join("\n")); return t.data ?? t }
const rows: any[] = []
for (const [label, args] of [
  ["A. project default (what a caller gets first)", { maxNodes: 30 }],
  ["B. module scope on the payment feature (lib/features/wallet)", { scope: "module", target: "lib/features/wallet", maxNodes: 40 }],
  ["C. same, classes only (the architecture view)", { scope: "module", target: "lib/features/wallet", symbolKinds: ["class"], maxNodes: 40 }],
  ["D. feature search for 'payment'", { scope: "feature", target: "payment", maxNodes: 30 }],
] as Array<[string, any]>) {
  const g = await ask(args)
  const kinds: Record<string, number> = {}
  for (const n of g.nodes) kinds[n.type] = (kinds[n.type] ?? 0) + 1
  const files = [...new Set(g.nodes.map((n: any) => String(n.filePath)))]
  const dirs = [...new Set(files.map((f) => f.split("/").slice(0, 4).join("/")))]
  rows.push({
    label,
    total: g.totalNodesAvailable, returned: g.nodes.length, links: g.links.length,
    kindCensus: kinds,
    distinctFiles: files.length,
    directories: dirs.slice(0, 8),
    // Is the page legible as ARCHITECTURE? A page dominated by constants/properties is
    // the noise case the tool's own docs warn about.
    noisyShare: ((g.nodes.filter((n: any) => n.type === "constant" || n.type === "property" || n.type === "variable").length) / Math.max(1, g.nodes.length)).toFixed(2),
    sampleNames: g.nodes.slice(0, 8).map((n: any) => `${n.name}:${n.type}`),
  })
}
console.log(JSON.stringify(rows, null, 1))
process.exit(0)
