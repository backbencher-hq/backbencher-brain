// Multi-language proof on a REAL Go corpus (bettercap, 1,981 files).
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/bettercap"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
for (const sym of process.argv.slice(2, 8).length ? process.argv.slice(2, 8) : ["NewSession","IModule","Run"]) {
  const t0 = Date.now()
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  const ms = Date.now() - t0
  if (r.isError) { console.log(`${sym}: REFUSED (${ms}ms) ${r.content[0].text.slice(0, 90)}`); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const langs: Record<string, number> = {}
  for (const d of j.data.impact) langs[d.language || "?"] = (langs[d.language || "?"] ?? 0) + 1
  console.log(JSON.stringify({ sym, ms, rootLang: j.data.root.language, nameMatches: j.data.rootMatch?.nameMatches,
    shown: j.summary.shownCount, direct: j.summary.directCount, total: j.summary.totalCountIfKnown,
    truncated: j.summary.truncated, depLangs: langs,
    crossCopy: j.summary.crossCopy ? { copies: j.summary.crossCopy.nameMatches, others: j.summary.crossCopy.dependentsOnOtherCopies } : null }))
}
