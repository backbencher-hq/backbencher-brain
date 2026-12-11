import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const p = "<corpus-root>/SampleApp"
const h = (createToolHandlers() as any).bb_impact
for (const sym of ["failure","text","order","app","read"]) {
  const r = await h({ symbol: sym }, { projectPath: p, projectId: getProjectId(p) })
  if (r.isError) { console.log(sym, "ERROR", r.content[0].text.slice(0,140)); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  console.log(`\n=== ${sym}: nameMatches=${j.data.rootMatch?.nameMatches} via=${j.data.rootMatch?.via} picked=${j.data.root.file}:${j.data.root.line}`)
  console.log(`  directCount=${j.summary.directCount} shown=${j.summary.shownCount} total=${j.summary.totalCountIfKnown} absent=${JSON.stringify(j.summary.absenceDeclaration)}`)
}
