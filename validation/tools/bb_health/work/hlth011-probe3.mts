// The NEGATIVE CONTROL for HLTH-011: a kind with genuinely ZERO embeddings must
// still be reported. A fix that silences the false claim by silencing the true
// one is not a fix - it is the same defect facing the other way.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Database } from "bun:sqlite"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../src/intelligence/health/health-provider"

const root = mkdtempSync(path.join(tmpdir(), "bb-hlth011c-"))
mkdirSync(path.join(root, "src"), { recursive: true })
for (let i = 0; i < 20; i++) writeFileSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\nexport interface I${i} { a: number }\n`)
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})
const dbPath = BrainDatabase.getDbPath(pid as any)
const db = new Database(dbPath)
const ins = db.prepare("INSERT INTO brain_semantic_embedding (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, embedding_blob, vector_dimension, content_hash, last_updated) VALUES (?,?,?,?,?,?,?,?,?,?)")
const blob = Buffer.alloc(1024)
// Embed ONLY 'function'. 'interface' and 'property' are therefore genuinely
// never attempted -> 0 coverage -> must be reported.
for (const s of db.query("SELECT id, symbol_type FROM brain_symbol WHERE project_id=? AND symbol_type='function'").all(pid) as any[]) {
  ins.run(`${pid}:emb:${s.id}`, pid, s.id, s.symbol_type, "m", "", blob, 256, "h", Date.now())
}
const coverage = db.query(`SELECT s.symbol_type k, COUNT(*) total,
  SUM(CASE WHEN EXISTS(SELECT 1 FROM brain_semantic_embedding e WHERE e.entity_id=s.id) THEN 1 ELSE 0 END) embedded
  FROM brain_symbol s WHERE s.project_id=? GROUP BY s.symbol_type`).all(pid) as any[]
const r: any = await getUnifiedHealth(pid, root, { verbose: true })
const line = formatUnifiedHealth(r).split("\n").find((l: string) => l.startsWith("unembedded kinds:")) ?? "(absent)"
const zeroCovered = coverage.filter((c: any) => c.embedded === 0).map((c: any) => c.k).sort()
const reported = (r.embeddings.unembeddedKinds ?? []).map((x: any) => x.kind).sort()
writeFileSync(path.resolve("validation/tools/bb_health/evidence/hlth011-probe-zerocoverage.json"), JSON.stringify({
  coverage, zeroCoveredKinds: zeroCovered, reportUnembeddedKinds: r.embeddings.unembeddedKinds, renderedLine: line,
  NEGATIVE_CONTROL_PASSES: JSON.stringify(zeroCovered) === JSON.stringify(reported),
}, null, 1))
rmSync(path.dirname(dbPath), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
