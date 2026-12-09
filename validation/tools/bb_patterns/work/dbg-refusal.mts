// Build the small fixture the m64 gate uses and inspect the refusal path directly.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
process.env.BB_DATA_DIR = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/bbdata"
process.env.BB_NO_AUTO_REFRESH = "1"
const { getProjectId } = await import("<corpus-root>/mcp/backbencher-brain/src/cli/index")
const { indexProjectParallel } = await import("<corpus-root>/mcp/backbencher-brain/src/ast/parallel-indexer")
const { BrainDatabase } = await import("<corpus-root>/mcp/backbencher-brain/src/brain/database")
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const root = mkdtempSync(path.join(tmpdir(), "dbg-refusal-"))
mkdirSync(path.join(root, "src"), { recursive: true })
writeFileSync(path.join(root, "src", "a.ts"), "export function lonelyTarget(): number { return 1 }\nexport function caller(): number { return 2 }\n")
const projectId = getProjectId(root)
await indexProjectParallel(projectId, root, {})
const Database = (await import("better-sqlite3")).default
const dbPath = BrainDatabase.getDbPath(projectId)
const rw = new Database(dbPath)
const sym = rw.prepare("SELECT id FROM brain_symbol WHERE name='lonelyTarget'").get() as any
rw.prepare(`INSERT INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, relationship_type, confidence, metadata, is_cross_file)
  VALUES ('rel-x', ?, ?, ?, 'overrides', 0.5, '{"evidenceClass":"inferred"}', 1)`).run(projectId, sym.id, sym.id)
rw.close()
const rep = await detectOrphans(projectId as any, { minConfidence: 0 })
console.log("candidates:", rep.summary.candidatesTotal)
console.log("unverified:", JSON.stringify((rep.summary as any).unverifiedUsageEdges, null, 1))
