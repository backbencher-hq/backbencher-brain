// Is the projection LOSSLESS for the rows the SQL selection returns? If yes, then
// `offset` can be pushed into SQL and the page is exact by construction.
import { BrainDatabase } from "../../../../src/brain/database"
import { DependencyGraphVisualizer } from "../../../../src/ast/dependency-graph-visualizer"
import { getProjectId } from "../../../../src/util/project-id"
const root = "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
const edges = "EXISTS(SELECT 1 FROM brain_relationship r WHERE r.source_symbol_id=s.id) OR EXISTS(SELECT 1 FROM brain_relationship r WHERE r.target_symbol_id=s.id)"
for (const off of [0, 1040, 5000]) {
  const limit = off + 20
  const syms = raw.prepare(`SELECT s.id,s.name,s.symbol_type,s.line_start,s.gravity_score,f.language,f.relative_path AS file, (${edges}) AS has_edges FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND (s.symbol_type NOT IN ('local','variable') OR (${edges})) ORDER BY s.gravity_score DESC, s.line_start, s.id LIMIT ?`).all(pid, limit) as any[]
  const ids = syms.map((s) => s.id); const rels: any[] = []
  for (let i = 0; i < ids.length; i += 100) { const c = ids.slice(i, i + 100)
    rels.push(...(raw.prepare(`SELECT source_symbol_id AS source_id,target_symbol_id AS target_id,relationship_type FROM brain_relationship WHERE project_id=? AND source_symbol_id IN (${c.map(() => "?").join(",")}) AND target_symbol_id IN (${ids.map(() => "?").join(",")})`).all(pid, ...c, ...ids) as any[])) }
  const g = DependencyGraphVisualizer.generateGraphData(syms, rels, {})
  const byType: Record<string, number> = {}
  const kept = new Set(g.nodes.map((n: any) => n.id))
  for (const s of syms) if (!kept.has(s.id)) byType[s.symbol_type] = (byType[s.symbol_type] ?? 0) + 1
  console.log(JSON.stringify({ off, fetched: syms.length, projected: g.nodes.length, dropped: syms.length - g.nodes.length, byType, excluded: g.excluded.symbols }))
}
process.exit(0)
