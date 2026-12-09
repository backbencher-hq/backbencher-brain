// HLTH-011, the real shape: a kind that is PARTIALLY embedded.
//
// The field's contract says "Symbol kinds with ZERO embeddings — unattempted, not
// partial". The query is
//   WHERE NOT EXISTS (embedding for s.id) GROUP BY s.symbol_type
// which returns a kind whenever ANY ONE of its symbols lacks a vector. A kind
// that is 30/30 embedded is correctly absent, but a kind at 29/30 is published
// with the claim "never attempted, not partially covered" - which is the exact
// inverse of the truth for that kind.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Database } from "bun:sqlite"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../src/intelligence/health/health-provider"

const root = mkdtempSync(path.join(tmpdir(), "bb-hlth011b-"))
mkdirSync(path.join(root, "src"), { recursive: true })
for (let i = 0; i < 20; i++) writeFileSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\nexport interface I${i} { a: number }\n`)
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})
const dbPath = BrainDatabase.getDbPath(pid as any)
const db = new Database(dbPath)

const byKind = db.query("SELECT symbol_type k, COUNT(*) n FROM brain_symbol WHERE project_id=? GROUP BY symbol_type").all(pid) as any[]
const ins = db.prepare("INSERT INTO brain_semantic_embedding (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, embedding_blob, vector_dimension, content_hash, last_updated) VALUES (?,?,?,?,?,?,?,?,?,?)")
const blob = Buffer.alloc(1024)

// Embed ALL of one kind, and ALL BUT ONE of the other. Nothing is "unattempted".
const kinds = byKind.map((x: any) => x.k)
const target = kinds.find((k: string) => k === "function") ?? kinds[0]
const other = kinds.find((k: string) => k !== target)
for (const k of kinds) {
  const syms = db.query("SELECT id, symbol_type FROM brain_symbol WHERE project_id=? AND symbol_type=?").all(pid, k) as any[]
  const take = k === other ? syms.length - 1 : syms.length
  for (const s of syms.slice(0, take)) ins.run(`${pid}:emb:${s.id}`, pid, s.id, s.symbol_type, "m", "", blob, 256, "h", Date.now())
}

const coverage = db.query(`SELECT s.symbol_type k, COUNT(*) total,
  SUM(CASE WHEN EXISTS(SELECT 1 FROM brain_semantic_embedding e WHERE e.entity_id=s.id) THEN 1 ELSE 0 END) embedded
  FROM brain_symbol s WHERE s.project_id=? GROUP BY s.symbol_type`).all(pid) as any[]

const r: any = await getUnifiedHealth(pid, root, { verbose: true })
const rendered = formatUnifiedHealth(r)
const line = rendered.split("\n").find((l: string) => l.startsWith("unembedded kinds:")) ?? "(absent)"

const partiallyCovered = coverage.filter((c: any) => c.embedded > 0 && c.embedded < c.total).map((c: any) => c.k)
const zeroCovered = coverage.filter((c: any) => c.embedded === 0).map((c: any) => c.k)

const out = {
  coverage,
  partiallyCoveredKinds: partiallyCovered,
  zeroCoveredKinds: zeroCovered,
  reportUnembeddedKinds: r.embeddings.unembeddedKinds,
  renderedLine: line,
  // THE FALSE CLAIM: a kind listed under "never attempted, not partially covered"
  // that is, by measurement, partially covered.
  INVENTED_KINDS: (r.embeddings.unembeddedKinds ?? []).map((x: any) => x.kind).filter((k: string) => partiallyCovered.includes(k)),
  claimsNeverAttempted: /never attempted, not partially covered/.test(line),
}
writeFileSync(path.resolve("validation/tools/bb_health/evidence/hlth011-probe-partial.json"), JSON.stringify(out, null, 1))
rmSync(path.dirname(dbPath), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
