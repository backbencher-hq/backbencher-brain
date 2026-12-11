// PATT-022: time the handler's OWN post-engine stages by calling them directly with
// the same inputs the handler would build. This isolates "work the tool does besides
// the two engines" without editing shipped code.
import Database from "better-sqlite3"
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readonly: true })

// (1) the parse-completeness probe
const PARSE = `SELECT f.relative_path AS rel, f.has_syntax_errors AS se
  FROM brain_file f WHERE f.project_id = ?
  AND (f.has_syntax_errors = 1 OR (COALESCE(f.line_count,0) > 0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id=f.id AND COALESCE(s.line_end,0) > f.line_count)))`
let s = performance.now(); db.prepare(PARSE).all(projectId); const parseMs = performance.now() - s

// (2) total file count
s = performance.now(); db.prepare(`SELECT COUNT(*) c FROM brain_file WHERE project_id=?`).get(projectId); const countMs = performance.now() - s

// (3) the W10 store-bound-import counter (handler.ts, orphaned branch)
s = performance.now()
db.prepare(`SELECT COUNT(*) AS bound FROM brain_relationship WHERE project_id = ? AND relationship_type = 'imports' AND target_symbol_id IS NOT NULL`).get(projectId)
const importCountMs = performance.now() - s

// (4) derivedStaleness over 5 paths
const { derivedStaleness } = await import("../../../../src/mcp/tools/shared")
s = performance.now()
derivedStaleness(db, projectId as any, ["lib/a.dart", "lib/b.dart", "lib/c.dart", "lib/d.dart", "lib/e.dart"])
const staleMs = performance.now() - s

// (5) my own ranking (two calls in the all scope)
s = performance.now()
const { buildProductRanking } = await import("../../../../src/intelligence/patterns/product-rank")
buildProductRanking(db, projectId); buildProductRanking(db, projectId)
const rankMs = performance.now() - s

console.log("handler's OWN stages (warm):")
console.log("  partialParseFacts      ", parseMs.toFixed(0).padStart(6), "ms")
console.log("  totalFiles COUNT       ", countMs.toFixed(0).padStart(6), "ms")
console.log("  store-bound imports    ", importCountMs.toFixed(0).padStart(6), "ms")
console.log("  derivedStaleness(5)    ", staleMs.toFixed(0).padStart(6), "ms")
console.log("  buildProductRanking x2 ", rankMs.toFixed(0).padStart(6), "ms")
const sum = parseMs + countMs + importCountMs + staleMs + rankMs
console.log("  SUM                    ", sum.toFixed(0).padStart(6), "ms")
