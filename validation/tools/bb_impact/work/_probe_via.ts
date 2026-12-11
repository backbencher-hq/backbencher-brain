import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const p = "<corpus-root>/SampleApp"
const h = (createToolHandlers() as any).bb_impact
for (const sym of ["StripeService","formatAmount","WalletResult"]) {
  const r = await h({ symbol: sym }, { projectPath: p, projectId: getProjectId(p) })
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const vias: Record<string, number> = {}
  for (const x of j.data.impact as any[]) {
    const k = `${x.depth}|${x.via}|${x.viaMember ?? ""}`
    vias[k] = (vias[k] ?? 0) + 1
  }
  console.log(sym, "cascade", JSON.stringify(j.summary.cascade), "rootType", j.data.root.symbolType)
  console.log("  ", JSON.stringify(vias))
  console.log("   first:", JSON.stringify(Object.keys(j.data.impact[0])))
}
