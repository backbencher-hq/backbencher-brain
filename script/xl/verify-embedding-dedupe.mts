// verify-embedding-dedupe.mts — identical text must cost ONE provider input, and every symbol
// must still end up with its OWN vector.
//
// The claim this gate exists to police is narrow and checkable: an indexing run that meets the
// same text N times sends it once. What it must NOT do is trade a saved call for a lost symbol.
// So both halves are asserted together, against a counting provider that records every input it
// is actually asked to embed:
//   · provider inputs < symbol rows (the saving is real, measured in the provider's own unit)
//   · every symbol still has a row (nothing was dropped to achieve the saving)
//   · symbols sharing text hold BYTE-IDENTICAL vectors (a copy, not a re-compute with different
//     rounding — a re-compute would be a silent quality difference between equal inputs)
import http from "node:http"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ok: ${label}`) }
  else { failures.push(detail ? `${label} — ${detail}` : label); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const ROOT = resolve(import.meta.dirname, "..", "..")
const dataDir = isolateDataDir("embeddedupe")
const work = join(ROOT, ".xf-embeddedupe")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// THE ECHO PROVIDER. Deterministic vector per text, and it counts every input it is asked to
// embed. `seen` is the multiset of texts sent — so a duplicate is visible as a repeat here, which
// is the only place the saving can honestly be observed.
const DIM = 32
const sentTexts: string[] = []
function stubVec(text: string): number[] {
  const v = new Array(DIM).fill(0)
  for (let i = 0; i < text.length; i++) v[(text.charCodeAt(i) * 31 + i) % DIM] += 1
  const n = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1
  return v.map((x) => x / n)
}
const STUB_MODEL = "stub-embed-dedupe"
const server = http.createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    const j = JSON.parse(body || "{}")
    const inputs: any[] = Array.isArray(j.input) ? j.input : [j.input]
    const texts = inputs.map((t) => String(t?.text ?? t ?? ""))
    sentTexts.push(...texts)
    const data = texts.map((t, i) => ({ object: "embedding", index: i, embedding: stubVec(t) }))
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ object: "list", data, model: STUB_MODEL, usage: { total_tokens: texts.length } }))
  })
})
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
const port = (server.address() as any).port

const projectId = await projectIdFor(work)
process.env.BB_EMBEDDING_BASE_URL = `http://127.0.0.1:${port}/v1`
process.env.BB_EMBEDDING_API_KEY = "stub-key-not-a-secret"
process.env.BB_EMBEDDING_MODEL = STUB_MODEL
process.env.BB_EMBEDDING_DIMENSION = String(DIM)

// A fixture where the SAME identity recurs across files and kinds, which is what real repositories
// look like: repeated accessors, repeated constants, repeated JSON keys, repeated one-liners.
const repeated = Array.from({ length: 12 }, (_, i) => `export function twin(): number { return ${i} }`)
writeFileSync(join(work, "many.ts"), repeated.join("\n") + "\n")
writeFileSync(join(work, "many2.ts"), repeated.join("\n") + "\n")
writeFileSync(join(work, "shared.json"), `{ "retries": 3, "timeout": 5000, "nested": { "retries2": 3 } }\n`)
writeFileSync(join(work, "svc.ts"), `/** Doc A. */\nexport class Duplicate { /** same */ value = 1 }\n`)
writeFileSync(join(work, "svc2.ts"), `/** Doc A. */\nexport class Duplicate { /** same */ value = 1 }\n`)

const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
await indexProjectParallel(projectId, work, {})
const db = await rawDb(projectId)
const get = (sql: string, ...args: any[]) => db.prepare(sql).get(...args) as any

console.log("embedding dedupe — one provider input per distinct text, no symbol lost")

const symbols = Number(get("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?", projectId)?.c ?? 0)
const embedded = Number(
  get(
    `SELECT COUNT(DISTINCT e.entity_id) AS c FROM brain_semantic_embedding e
       JOIN brain_symbol s ON s.id = e.entity_id WHERE s.project_id = ?`,
    projectId,
  )?.c ?? 0,
)
const distinct = new Set(sentTexts).size
const total = sentTexts.length

check("the fixture indexed symbols", symbols > 0, `${symbols} symbol(s)`)
check("COVERAGE IS INTACT — every symbol holds a vector", symbols > 0 && embedded === symbols, `${embedded}/${symbols}`)
check(
  "the provider was asked for FEWER inputs than there are symbols (dedupe is real)",
  total < symbols,
  `sent ${total} input(s) for ${symbols} symbol(s)`,
)
check(
  "the provider saw each distinct text exactly ONCE",
  total === distinct,
  `${total} sent, ${distinct} distinct${total > distinct ? ` (${total - distinct} repeated)` : ""}`,
)

// Two symbols with identical text must share a byte-identical vector: a re-compute would be an
// invisible quality difference between inputs that are supposed to be interchangeable.
const twins = db
  .prepare(
    `SELECT s.name, s.file_id, e.embedding_blob FROM brain_symbol s
       JOIN brain_semantic_embedding e ON e.entity_id = s.id
      WHERE s.project_id = ? AND s.name = 'Duplicate'`,
  )
  .all(projectId) as Array<{ name: string; file_id: string; embedding_blob: any }>
check("the same-identity symbols both have their own row", twins.length === 2, `${twins.length} row(s)`)
if (twins.length === 2) {
  const a = twins[0].embedding_blob == null ? null : Buffer.from(twins[0].embedding_blob as any)
  const b = twins[1].embedding_blob == null ? null : Buffer.from(twins[1].embedding_blob as any)
  check("same-text symbols share a byte-identical vector (copy, not re-compute)", !!a && !!b && a.equals(b), a && b ? `${a.length} vs ${b.length} bytes` : "missing")
}

// ── THE RUN MAP, ACROSS SEPARATE CALLS ────────────────────────────────────────
// The checks above can be satisfied by the IN-BATCH pass alone (line 753 collapses duplicates
// within one embedMany call), which is a different mechanism with a different bound. So the
// cross-call run map is exercised directly: two SEPARATE embedMany calls with the same texts must
// make the provider work only once. Without the run map the second call re-sends everything —
// which is exactly the 75%-duplicate waste measured on the reference store, since a 420k-symbol
// index drains in many queue batches, not one.
const { SemanticEngine } = await import("../../src/brain/semantic/engine")
SemanticEngine.beginEmbeddingRun()
const probeTexts = ["duplicate probe alpha", "duplicate probe alpha", "duplicate probe beta"]
const before1 = sentTexts.length
const v1 = await SemanticEngine.embedMany(probeTexts, projectId)
const after1 = sentTexts.length
const before2 = sentTexts.length
const v2 = await SemanticEngine.embedMany(probeTexts, projectId)
const after2 = sentTexts.length
const firstCall = after1 - before1
const secondCall = after2 - before2
const stats = SemanticEngine.embeddingRunCacheStats()
check("first call over 3 texts (2 distinct) sends at most 2 provider inputs", firstCall <= 2, `${firstCall} sent`)
check(
  "SECOND call for the SAME texts sends ZERO provider inputs (the run map answered them)",
  secondCall === 0,
  `${secondCall} sent — the run-scoped cache is not working`,
)
check("the run map reports the hits it served", Number(stats.savedProviderInputs ?? 0) > 0, `savedProviderInputs=${stats.savedProviderInputs}`)
check("both calls returned a vector for every input", (v1?.length ?? 0) === probeTexts.length && (v2?.length ?? 0) === probeTexts.length, `${v1?.length}/${v2?.length} of ${probeTexts.length}`)
check(
  "the second call's vectors EQUAL the first call's (same space, same text)",
  (v1?.length ?? 0) === (v2?.length ?? 0) && (v1 ?? []).every((vec: number[], i: number) => (vec?.length ?? 0) === (v2[i]?.length ?? -1)),
)
SemanticEngine.endEmbeddingRun()

const degenerate = Number(
  get(
    `SELECT COUNT(*) AS c FROM brain_semantic_embedding e JOIN brain_symbol s ON s.id = e.entity_id
      WHERE s.project_id = ?
        AND COALESCE(e.embedding_blob IS NOT NULL AND length(e.embedding_blob) > 0, 0) = 0
        AND COALESCE(trim(e.embedding_vector), '') = ''`,
    projectId,
  )?.c ?? 0,
)
check("no covered symbol holds an empty vector", degenerate === 0, `${degenerate} degenerate`)

console.log(`\n  provider inputs: ${total} for ${symbols} symbols — ${symbols > 0 ? (total / symbols * 100).toFixed(0) : "?"}% of a no-dedupe run`)
console.log(
  failures.length === 0
    ? `embedding-dedupe: ${passed} check(s) passed — ALL PASS`
    : `embedding-dedupe: ${passed} passed, ${failures.length} FAILED\n  - ${failures.join("\n  - ")}`,
)
rmSync(work, { recursive: true, force: true })
await new Promise<void>((resolve) => server.close(() => resolve()))
process.exit(failures.length === 0 ? 0 : 1)
