// MULTI-LANGUAGE FIXTURE PROOF (Lead item 4): Rust / Ruby / Java / C / C++, indexed into
// a WORKSPACE BB_DATA_DIR (~/.bb is read-only), then drawn and grouped per language.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import path from "node:path"

const base = path.join(process.cwd(), "validation/tools/bb_visualize/work/multilang-fixtures")
const h: any = createToolHandlers().bb_visualize
const out: any[] = []
for (const lang of ["rust", "ruby", "java", "c", "cpp"]) {
  const root = path.join(base, lang)
  const pid: any = getProjectId(root)
  await indexProjectParallel(pid, root, {})
  const ctx = { projectPath: root, projectId: pid }
  const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); const t = JSON.parse(r.content.map((c: any) => c.text).join("\n")); return t.data ?? t }
  const g = await ask({ maxNodes: 50 })
  const langs: Record<string, number> = {}
  for (const n of g.nodes) langs[n.group] = (langs[n.group] ?? 0) + 1
  const kinds: Record<string, number> = {}
  for (const n of g.nodes) kinds[n.type] = (kinds[n.type] ?? 0) + 1
  const regions: Record<string, number> = {}
  for (const n of g.nodes) { const seg = String(n.filePath ?? "").split("/").slice(0, 2).join("/"); regions[seg] = (regions[seg] ?? 0) + 1 }
  const html = (await h({ format: "html", maxNodes: 50 }, ctx)).content.map((c: any) => c.text).join("\n")
  out.push({
    lang,
    totalNodesAvailable: g.totalNodesAvailable,
    returned: g.nodes.length,
    links: g.links.length,
    languageCensus: langs,
    kindCensus: kinds,
    regions: Object.entries(regions).sort((a, b) => b[1] - a[1]),
    htmlBytes: html.length,
    htmlDeclaresLayout: /data-bb-layout/.test(html),
    symbols: g.nodes.map((n: any) => `${n.name}:${n.type}`).slice(0, 12),
  })
}
console.log(JSON.stringify(out, null, 1))
process.exit(0)
