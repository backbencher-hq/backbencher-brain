// HLTH-011: does `unembedded kinds:` name a kind that WAS embedded?
//
// The field's own contract (health-provider.ts types) is "Symbol kinds with ZERO
// embeddings — unattempted, not partial". The query groups symbols WITHOUT an
// embedding by symbol_type, which lists a kind whenever ANY of its symbols lacks
// a vector — including a kind that is 99% embedded. The line then prints
// "these symbols are NOT semantically searchable (never attempted...)".
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Database } from "bun:sqlite"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../src/intelligence/health/health-provider"

const root = mkdtempSync(path.join(tmpdir(), "bb-hlth011-"))
mkdirSync(path.join(root, "src"), { recursive: true })
for (let i = 0; i < 30; i++) writeFileSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})
const dbPath = BrainDatabase.getDbPath(pid as any)

// Simulate "every kind IS embedded": give EVERY symbol a vector of the right
// shape. Then no kind has zero embeddings, so the field must be EMPTY.
const db = new Database(dbPath)
const syms = db.query("SELECT id, project_id, symbol_type FROM brain_symbol WHERE project_id=?").all(pid) as any[]
const ins = db.prepare("INSERT INTO brain_semantic_embedding (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, embedding_blob, vector_dimension, content_hash, last_updated) VALUES (?,?,?,?,?,?,?,?,?,?)")
const blob = Buffer.alloc(1024) // 256 float32 dims
for (const s of syms) ins.run(`${pid}:emb:${s.id}`, pid, s.id, s.symbol_type, "fixture-model", "", blob, 256, "h", Date.now())

const totalSyms = db.query("SELECT COUNT(*) n FROM brain_symbol WHERE project_id=?").get(pid) as any
const totalEmb = db.query("SELECT COUNT(*) n FROM brain_semantic_embedding WHERE project_id=?").get(pid) as any
const embeddedKinds = db.query("SELECT DISTINCT symbol_type k FROM brain_symbol s WHERE s.project_id=? AND EXISTS(SELECT 1 FROM brain_semantic_embedding e WHERE e.entity_id=s.id)").all(pid) as any[]
const unembeddedSymbols = db.query("SELECT COUNT(*) n FROM brain_symbol s WHERE s.project_id=? AND NOT EXISTS(SELECT 1 FROM brain_semantic_embedding e WHERE e.entity_id=s.id)").get(pid) as any

const r: any = await getUnifiedHealth(pid, root, { verbose: true })
const rendered = formatUnifiedHealth(r)
const line = rendered.split("\n").find((l: string) => l.startsWith("unembedded kinds:")) ?? "(absent)"

const out = {
  symbols: totalSyms.n,
  embeddings: totalEmb.n,
  everySymbolEmbedded: totalSyms.n === totalEmb.n,
  embeddedKinds: embeddedKinds.map((x: any) => x.k),
  unembeddedSymbols: unembeddedSymbols.n,
  reportUnembeddedKinds: r.embeddings.unembeddedKinds,
  renderedLine: line,
  INVENTS_A_CLAIM: everySymbolEmbeddedCheck(unembeddedSymbols.n, r.embeddings.unembeddedKinds),
}
function everySymbolEmbeddedCheck(unembedded: number, kinds: any[]) {
  // if NO symbol lacks a vector, then NO kind can have "zero embeddings"
  return unembedded === 0 && kinds.length > 0
}
writeFileSync(path.resolve("validation/tools/bb_health/evidence/hlth011-probe.json"), JSON.stringify(out, null, 1))
rmSync(path.dirname(dbPath), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
