// MULTI-LANGUAGE PROOF (Lead item 4). Does the region map group SENSIBLY per language?
// SampleApp (Dart/TS/TSX/Python, read-only) and bettercap (Go, read-only).
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const h: any = createToolHandlers().bb_visualize
const out: any[] = []
for (const root of process.argv.slice(2)) {
  const pid: any = getProjectId(root)
  const ctx = { projectPath: root, projectId: pid }
  const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); if (r.isError) throw new Error(r.content.map((c: any) => c.text).join("\n").slice(0, 300)); const t = JSON.parse(r.content.map((c: any) => c.text).join("\n")); return t.data ?? t }
  const base = await ask({ maxNodes: 180 })
  const langs: Record<string, number> = {}
  for (const n of base.nodes) langs[n.group] = (langs[n.group] ?? 0) + 1
  // The region a node is grouped into: its top directory segment.
  const regions: Record<string, number> = {}
  for (const n of base.nodes) { const seg = String(n.filePath ?? "").split("/")[0] ?? "?"; regions[seg] = (regions[seg] ?? 0) + 1 }
  out.push({
    root,
    totalNodesAvailable: base.totalNodesAvailable,
    returnedNodes: base.nodes.length,
    languageCensus: langs,
    regionCensusTop: Object.entries(regions).sort((a, b) => b[1] - a[1]).slice(0, 10),
    nodeSelection: base.considered?.nodeSelection,
    // A per-language slice: the map must show that language's own structure.
    perLanguage: await (async () => {
      const res: any[] = []
      for (const lang of Object.keys(langs).slice(0, 4)) {
        try {
          const r = await ask({ maxNodes: 60, languages: [lang] })
          const lc: Record<string, number> = {}
          for (const n of r.nodes) { const seg = String(n.filePath ?? "").split("/")[0] ?? "?"; lc[seg] = (lc[seg] ?? 0) + 1 }
          res.push({ lang, total: r.totalNodesAvailable, returned: r.nodes.length, regions: Object.entries(lc).sort((a, b) => b[1] - a[1]).slice(0, 5), onlyThatLanguage: r.nodes.every((n: any) => n.group === lang) })
        } catch (e: any) { res.push({ lang, error: String(e.message).slice(0, 100) }) }
      }
      return res
    })(),
  })
}
console.log(JSON.stringify(out, null, 1))
process.exit(0)
