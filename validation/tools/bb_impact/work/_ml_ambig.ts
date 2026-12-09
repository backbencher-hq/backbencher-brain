import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const fx = path.join(ROOT, "validation/tools/bb_impact/work/fixtures/ml")
const pid = getProjectId(fx)
const h = (createToolHandlers() as any).bb_impact
for (const sym of ["calc_sum"]) {
  const r = await h({ symbol: sym }, { projectPath: fx, projectId: pid })
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  console.log(`=== ${sym} nameMatches=${j.data.rootMatch?.nameMatches} picked=${j.data.root.file} (${j.data.root.language})`)
  console.log("crossCopy:", JSON.stringify(j.summary.crossCopy, null, 1))
  console.log("scopeStatement:", j.summary.scopeStatement)
  const withFile = await h({ symbol: sym, file: "ruby/lib/calc.rb" }, { projectPath: fx, projectId: pid })
  const j2 = JSON.parse(withFile.content.map((i: any) => i.text).join("\n"))
  console.log(`\n  with file=ruby/lib/calc.rb -> root=${j2.data.root.file} (${j2.data.root.language}) deps=[${j2.data.impact.map((d: any) => d.name).join(", ")}]`)
}
