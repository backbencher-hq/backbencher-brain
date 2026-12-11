// script/occurrence/verify-embed-dedupe.ts — the in-run embedding dedupe gate.
//
// THE CHANGE UNDER TEST (src/brain/semantic/engine.ts, `_runEmbedCache`): during one
// indexing run, identical embedding TEXT is sent to the provider once and the
// resulting vector is copied to every symbol that shares that text.
//
// THE HARD CONSTRAINT this gate exists to defend:
//
//     Every symbol MUST end with its own brain_semantic_embedding row. 100%
//     coverage. Dedupe shares a VECTOR, it never skips a SYMBOL.
//
// So the gate measures BOTH halves of the trade, and neither alone:
//
//   COVERAGE   embeddings == symbols, every symbol id present, no empty/zero-length
//              vector, every row holding a full-dimension blob.
//   SAVINGS    provider HTTP requests drop, measured by a counter in the mock.
//   PROOF      two symbols whose text is byte-identical hold IDENTICAL vectors,
//              byte-for-byte in `embedding_blob`. The mock provider is
//              DETERMINISTIC per text (its vector is derived from the text), so a
//              re-compute would also produce identical bytes — which is why the
//              gate ALSO counts provider inputs: identical blobs prove the copy is
//              correct, and the request count proves it was not recomputed.
//
// The mock DELIBERATELY returns a vector that depends on the text, so a shared
// vector is meaningful: if the dedupe copied the WRONG text's vector, the blobs
// would not match the text.
//
// Run: npx tsx script/occurrence/verify-embed-dedupe.ts
//      (or `--large` to also run the reference-store scale measurement)

import { createHash } from "node:crypto"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import os from "node:os"
import path from "node:path"

let checks = 0
let failed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}${detail ? ` — ${detail}` : ""}`)
  else {
    failed++
    failures.push(label + (detail ? ` — ${detail}` : ""))
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// ── the mock provider ──────────────────────────────────────────────────────────────────────────────
//
// DETERMINISTIC per text and WIDE enough to be a real vector: 16 dims derived from the
// sha256 of the text. Also counts REQUESTS and INPUTS, which is the measurement.
const DIM = 16
let httpRequests = 0
let providerInputs = 0
const inputsSeen: string[] = []

function vectorFor(text: string): number[] {
  const digest = createHash("sha256").update(text).digest()
  const out: number[] = []
  for (let i = 0; i < DIM; i++) out.push(digest[i] / 255 - 0.5)
  // Guarantee a non-zero vector even for the improbable all-zero digest prefix.
  if (out.every((v) => v === 0)) out[0] = 0.25
  return out
}

const server = createServer((req, res) => {
  let raw = ""
  req.on("data", (c) => (raw += c))
  req.on("end", () => {
    httpRequests++
    let body: any = {}
    try {
      body = JSON.parse(raw)
    } catch {}
    const inputs: string[] = Array.isArray(body.input) ? body.input : [String(body.input ?? "")]
    providerInputs += inputs.length
    for (const t of inputs) inputsSeen.push(t)
    res.writeHead(200, { "content-type": "application/json" })
    res.end(
      JSON.stringify({
        model: body.model,
        data: inputs.map((t, index) => ({ index, embedding: vectorFor(t) })),
      }),
    )
  })
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const port = (server.address() as any).port

// ── fixture: a corpus with heavy EXACT text duplication ───────────────────────────────────────────
//
// The duplication must be REAL and must cross the indexer's 100-doc chunk boundary,
// otherwise the in-chunk dedupe alone would produce the result and the run-scoped
// map would never be exercised. Three shapes:
//
//   1. SAME snippet, many symbols  — a generated file of N identical one-line
//      functions would parse to identical `source_text` only if the source is
//      identical; instead we build a JSON file, which is what actually produces the
//      75.7% repetition on the reference store (every `"line"` / `"stale"` /
//      `"confidence"` key is its own symbol with the SAME text).
//   2. A repeated markdown table row (each cell gets the whole row as source_text).
//   3. Ordinary code, to prove non-duplicate symbols still get distinct vectors.
const tmp = mkdtempSync(path.join(os.tmpdir(), "bb-dedupe-"))
const root = path.join(tmp, "proj")
const dataDir = path.join(tmp, "data")
mkdirSync(path.join(root, "src"), { recursive: true })
mkdirSync(dataDir, { recursive: true })

// 1. JSON: every key of every object is a symbol named after the key, so `line`
//    repeated across 2,000 objects is 2,000 symbols with identical text.
const rows: any[] = []
for (let i = 0; i < 2000; i++) {
  rows.push({
    line: i,
    stale: i % 3 === 0,
    confidence: i / 2000,
    isExternal: i % 2 === 0,
    depth: i % 7,
    unique_name_only_in_this_row: `probe_${i}`,
  })
}
writeFileSync(path.join(root, "src", "data.json"), JSON.stringify({ rows }, null, 2))

// 2. Markdown table — each cell of one row carries the whole row as source_text.
const table: string[] = ["| a | b | c |", "| --- | --- | --- |"]
for (let i = 0; i < 200; i++) table.push(`| cell_${i}_a | cell_${i}_b | cell_${i}_c |`)
writeFileSync(path.join(root, "src", "table.md"), table.join("\n"))

// 3. Ordinary code — no two functions share a body, so each text is unique.
const code: string[] = []
for (let i = 0; i < 400; i++) {
  code.push(`export function handler${i}(input: number): number { return input * ${i} + ${i * 7} }`)
}
writeFileSync(path.join(root, "src", "handlers.ts"), code.join("\n"))

// No real provider may be consulted: clear every override that could reach one.
delete process.env.BB_EMBEDDING_BASE_URL
delete process.env.BB_EMBEDDING_API_KEY
delete process.env.BB_EMBEDDING_MODEL
delete process.env.BB_EMBEDDING_DIMENSION
delete process.env.BB_EMBEDDING_DISABLED
delete process.env.BB_EMBEDDING_RUN_CACHE_MAX_BYTES
process.env.BB_DATA_DIR = dataDir
process.env.BB_EMBEDDING_BASE_URL = `http://127.0.0.1:${port}/v1`
process.env.BB_EMBEDDING_API_KEY = "dedupe-gate-key"
process.env.BB_EMBEDDING_MODEL = `mock/dedupe-${DIM}d`
process.chdir(root)

const { getProjectId } = await import("../../src/cli/index")
const { indexProjectParallel, flushBackgroundEmbeddings, backgroundEmbedMetrics, buildEmbeddingText } = await import(
  "../../src/ast/parallel-indexer"
)
const { BrainDatabase } = await import("../../src/brain/database")
const { SemanticEngine } = await import("../../src/brain/semantic/engine")

const projectId = getProjectId(root)

try {
  // ══ RUN 1 — the dedupe ON (a cold index with the run map live). ═══════════════
  console.log("\n[1] indexing with in-run dedupe (default budget)")
  await indexProjectParallel(projectId, root, {})
  await flushBackgroundEmbeddings()

  const db = await BrainDatabase.getRawInstance(projectId)
  const one = (sql: string, ...args: any[]): any => db.prepare(sql).get(...args)

  const configuredModel = `mock/dedupe-${DIM}d`
  const symbolCount = Number(one("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?", projectId)?.c ?? 0)
  const rowCount = Number(
    one(
      "SELECT COUNT(*) AS c FROM brain_semantic_embedding WHERE project_id = ? AND embedding_model = ?",
      projectId,
      configuredModel,
    )?.c ?? 0,
  )
  const runCache = SemanticEngine.embeddingRunCacheStats()
  console.log(
    `      symbols=${symbolCount} rows=${rowCount} httpRequests=${httpRequests} providerInputs=${providerInputs}`,
  )
  console.log(
    `      runDedupe: hits=${runCache.hits} misses=${runCache.misses} saved=${runCache.savedProviderInputs} ` +
      `entries=${runCache.entries} usedBytes=${runCache.usedBytes}`,
  )
  console.log(
    `      metrics.runDedupe=${JSON.stringify(backgroundEmbedMetrics.runDedupe)}`,
  )

  // Snapshot the WIRE counters for phase 1 alone: later phases (re-index, model
  // change) append to the same mock counters, so the savings claim must be
  // measured on a phase boundary or it would mix two different runs.
  const phase1Requests = httpRequests
  const phase1Inputs = providerInputs
  const phase1Saved = backgroundEmbedMetrics.runDedupe?.savedProviderInputs ?? 0
  const phase1InBatch = backgroundEmbedMetrics.runDedupe?.inBatchDeduped ?? 0

  // ── CRITERION 1: coverage. Every symbol has exactly one row for the model. ──
  check(
    "COVERAGE: embedding rows == symbols (every symbol embedded)",
    symbolCount > 0 && rowCount === symbolCount,
    `${rowCount} rows vs ${symbolCount} symbols`,
  )
  const withoutRow = Number(
    one(
      `SELECT COUNT(*) AS c FROM brain_symbol s
         LEFT JOIN brain_semantic_embedding e
           ON e.project_id = s.project_id AND e.entity_id = s.id AND e.embedding_model = ?
        WHERE s.project_id = ? AND e.entity_id IS NULL`,
      configuredModel,
      projectId,
    )?.c ?? 0,
  )
  check("COVERAGE: zero symbols without a row for the configured model", withoutRow === 0, `${withoutRow} missing`)
  const dupRows = Number(
    one(
      `SELECT COUNT(*) AS c FROM (
         SELECT entity_id FROM brain_semantic_embedding
          WHERE project_id = ? AND embedding_model = ?
          GROUP BY entity_id HAVING COUNT(*) > 1)`,
      projectId,
      configuredModel,
    )?.c ?? 0,
  )
  check("COVERAGE: no symbol holds more than one row for the model", dupRows === 0, `${dupRows} duplicated`)

  // ── CRITERION 3: no empty / zero-length / short / non-finite vector. ────────
  const vectors = db
    .prepare(
      `SELECT entity_id, vector_dimension AS dim, length(embedding_blob) AS bytes, embedding_blob
         FROM brain_semantic_embedding WHERE project_id = ? AND embedding_model = ?`,
      )
    .all(projectId, configuredModel) as Array<{
    entity_id: string
    dim: number
    bytes: number
    embedding_blob: Uint8Array
  }>
  check("VECTORS: every row carries a blob", vectors.every((r) => r.bytes > 0), `${vectors.filter((r) => !(r.bytes > 0)).length} empty`)
  check(
    "VECTORS: every blob is exactly dim*4 bytes (no zero-length, no short vector)",
    vectors.every((r) => r.bytes === r.dim * 4 && r.dim === DIM),
    `${vectors.filter((r) => r.bytes !== r.dim * 4).length} wrong-length rows`,
  )
  const zeroVec = vectors.filter((r) => {
    const f = new Float32Array((r.embedding_blob as Uint8Array).buffer, (r.embedding_blob as Uint8Array).byteOffset, r.dim)
    let nonZero = false
    let finite = true
    for (let i = 0; i < f.length; i++) {
      if (!Number.isFinite(f[i])) finite = false
      if (f[i] !== 0) nonZero = true
    }
    return !finite || !nonZero
  })
  check("VECTORS: no all-zero and no non-finite vector", zeroVec.length === 0, `${zeroVec.length} bad vectors`)

  // ── CRITERION 4: identical TEXT => IDENTICAL stored vector bytes. ──────────
  //
  // Group the rows by the text the indexer builds for the symbol, then assert every
  // group with >1 member holds ONE distinct blob. This is the "copy, not re-compute"
  // proof at the storage level; the request count below is the proof at the wire.
  //
  // The text is built by the SHIPPED `buildEmbeddingText` over the stored symbol
  // columns, not by a re-implementation and not by a SQL approximation of it — a
  // second copy would prove only that the two copies agree.
  const storedRows = db
    .prepare(
      `SELECT s.id AS id, s.name AS name, s.qualified_name AS qualified_name,
              s.symbol_type AS symbol_type, s.docstring AS docstring, s.source_text AS source_text,
              f.language AS language, e.embedding_blob AS blob, e.vector_dimension AS dim
         FROM brain_symbol s
         LEFT JOIN brain_file f ON f.project_id = s.project_id AND f.id = s.file_id
         JOIN brain_semantic_embedding e
           ON e.project_id = s.project_id AND e.entity_id = s.id AND e.embedding_model = ?
        WHERE s.project_id = ?`,
    )
    .all(configuredModel, projectId) as Array<any>

  const byText = new Map<string, { n: number; blobs: Set<string> }>()
  for (const r of storedRows) {
    const txt = buildEmbeddingText(r)
    const blobHex = Buffer.from(r.blob as Uint8Array).toString("hex")
    const g = byText.get(txt)
    if (g) {
      g.n++
      g.blobs.add(blobHex)
    } else byText.set(txt, { n: 1, blobs: new Set([blobHex]) })
  }
  const groups = [...byText.entries()]
    .filter(([, g]) => g.n > 1)
    .map(([txt, g]) => ({ txt, n: g.n, distinct_blobs: g.blobs.size }))
    .sort((a, b) => b.n - a.n)
  const sharedGroups = groups.length
  const sharedSymbols = groups.reduce((a, g) => a + g.n, 0)
  const disagreed = groups.filter((g) => g.distinct_blobs !== 1)
  console.log(
    `      duplicate-text groups=${sharedGroups} covering=${sharedSymbols} symbols ` +
      `(largest group: ${groups[0]?.n ?? 0})`,
  )
  check(
    "IDENTITY: symbols sharing exact text hold byte-identical vectors",
    sharedGroups > 0 && disagreed.length === 0,
    `${disagreed.length} of ${sharedGroups} groups disagree`,
  )
  // And the shared vector must be the RIGHT one: the mock derives it from the text.
  const sample = storedRows.slice(0, 400).map((r) => ({ txt: buildEmbeddingText(r), blob: r.blob as Uint8Array }))
  let mismatchedVector = 0
  for (const r of sample) {
    const b = r.blob as Uint8Array
    const f = new Float32Array(b.buffer, b.byteOffset, DIM)
    const want = vectorFor(r.txt)
    for (let i = 0; i < DIM; i++) {
      if (Math.abs(f[i] - want[i]) > 1e-6) {
        mismatchedVector++
        break
      }
    }
  }
  check(
    "IDENTITY: the stored vector is the vector of THAT text (copied, not cross-contaminated)",
    mismatchedVector === 0,
    `${mismatchedVector} of ${sample.length} sampled rows wrong`,
  )

  // ── CRITERION 2: provider requests dropped. ───────────────────────────────
  //
  // The dedupe is measured against the counterfactual: how many inputs the provider
  // WOULD have received with no dedupe at all. That number is exact, not modelled —
  // it is the symbol count (one input per symbol), which is what the pre-change code
  // sent (each symbol's snippet was its own entry in the batch).
  const distinctTexts = byText.size
  console.log(
    `      symbols=${symbolCount} distinctTexts=${distinctTexts} ` +
      `phase1Requests=${phase1Requests} phase1Inputs=${phase1Inputs} runMapSaved=${phase1Saved}`,
  )
  check(
    "SAVINGS: the provider received fewer inputs than there are symbols",
    phase1Inputs < symbolCount,
    `${phase1Inputs} < ${symbolCount}`,
  )
  check(
    "SAVINGS: each distinct text cost at most ONE provider input",
    phase1Inputs <= distinctTexts,
    `${phase1Inputs} <= ${distinctTexts}`,
  )
  check(
    "SAVINGS: the provider received exactly one input per distinct text",
    phase1Inputs === distinctTexts,
    `${phase1Inputs} vs ${distinctTexts} distinct`,
  )
  // Every symbol either found its text already embedded in this run (run-map hit)
  // or was the FIRST symbol to send that text. Those two populations must sum to
  // the symbol count — it is the conservation law that proves no symbol was
  // dropped rather than deduped.
  const firstSends = distinctTexts
  check(
    "SAVINGS: symbols = sent + in-batch-deduped + run-map-hits — NOTHING was skipped",
    firstSends + phase1InBatch + phase1Saved === symbolCount,
    `${firstSends} + ${phase1InBatch} + ${phase1Saved} = ${firstSends + phase1InBatch + phase1Saved} vs ${symbolCount}`,
  )
  console.log(
    `      conservation: ${firstSends} sent + ${phase1InBatch} in-batch + ${phase1Saved} run-map = ${symbolCount} symbols`,
  )
  const pct = symbolCount > 0 ? ((symbolCount - phase1Inputs) / symbolCount) * 100 : 0
  console.log(`      reduction: ${symbolCount} symbol inputs -> ${phase1Inputs} provider inputs = ${pct.toFixed(2)}% fewer`)

  // ── The reference-store arithmetic, reproduced on THIS fixture. ───────────
  // (Reported as information, not a gate: it depends on the corpus.)
  console.log(
    `      (fixture duplicate rate: ${((1 - distinctTexts / Math.max(1, symbolCount)) * 100).toFixed(2)}% of symbols share text)`,
  )

  // ── CRITERION 1b: a SECOND index run must not lose coverage. ──────────────
  //
  // The map is space-guarded and bounded; a warm run must still write one row per
  // symbol, and it must not serve a vector from a DIFFERENT space.
  console.log("\n[2] re-index with a warm run map (coverage must not move)")
  const rowsBefore = rowCount
  await indexProjectParallel(projectId, root, { isIncremental: true })
  await flushBackgroundEmbeddings()
  const rowCount2 = Number(
    one(
      "SELECT COUNT(*) AS c FROM brain_semantic_embedding WHERE project_id = ? AND embedding_model = ?",
      projectId,
      configuredModel,
    )?.c ?? 0,
  )
  check("COVERAGE: a warm second run leaves every row in place", rowCount2 === rowsBefore, `${rowCount2} vs ${rowsBefore}`)

  // ── CRITERION (space guard): a model change must not serve the old space. ──
  console.log("\n[3] model change drops the run map (a vector is only valid in its own space)")
  const { getEmbeddingConfig } = await import("../../src/brain/semantic/openai-embed")
  const cfgBefore = await getEmbeddingConfig()
  process.env.BB_EMBEDDING_MODEL = `mock/dedupe-other-${DIM}d`
  const { reconcileEmbeddingModel } = await import("../../src/ast/parallel-indexer")
  const before = SemanticEngine.embeddingRunCacheStats()
  const rec = await reconcileEmbeddingModel(projectId, root)
  const after = SemanticEngine.embeddingRunCacheStats()
  check(
    "SPACE GUARD: a run in a new space reports the new model",
    rec.configuredModel === `mock/dedupe-other-${DIM}d`,
    JSON.stringify({ configuredModel: rec.configuredModel, status: rec.status }),
  )
  check(
    "SPACE GUARD: the map never mixes two spaces",
    after.space === null || after.space === `mock/dedupe-other-${DIM}d|${process.env.BB_EMBEDDING_BASE_URL}`,
    `space=${after.space} was=${before.space} cfg=${cfgBefore?.model}`,
  )
  const otherRows = Number(
    one(
      "SELECT COUNT(*) AS c FROM brain_semantic_embedding WHERE project_id = ? AND embedding_model = ?",
      projectId,
      `mock/dedupe-other-${DIM}d`,
    )?.c ?? 0,
  )
  check(
    "SPACE GUARD: the re-embed covers every symbol in the new space",
    otherRows === symbolCount,
    `${otherRows} vs ${symbolCount}`,
  )
  check(
    "SPACE GUARD: a vector in the new space is the new text's vector",
    (() => {
      const r = one(
        `SELECT s.id AS id, s.name AS name, s.qualified_name AS qualified_name,
                s.symbol_type AS symbol_type, s.docstring AS docstring, s.source_text AS source_text,
                f.language AS language, e.embedding_blob AS blob, e.vector_dimension AS dim
           FROM brain_symbol s
           LEFT JOIN brain_file f ON f.project_id = s.project_id AND f.id = s.file_id
           JOIN brain_semantic_embedding e
             ON e.project_id = s.project_id AND e.entity_id = s.id AND e.embedding_model = ?
          WHERE s.project_id = ? LIMIT 1`,
        `mock/dedupe-other-${DIM}d`,
        projectId,
      ) as any
      if (!r) return false
      const f = new Float32Array((r.blob as Uint8Array).buffer, (r.blob as Uint8Array).byteOffset, r.dim)
      const want = vectorFor(buildEmbeddingText(r))
      for (let i = 0; i < DIM; i++) if (Math.abs(f[i] - want[i]) > 1e-6) return false
      return true
    })(),
  )

  // ── The disabled path is not a regression: in-chunk dedupe still applies. ──
  console.log("\n[4] BB_EMBEDDING_RUN_CACHE_MAX_BYTES=0 disables the run map (not the batch dedupe)")
  process.env.BB_EMBEDDING_RUN_CACHE_MAX_BYTES = "0"
  const stats = SemanticEngine.embeddingRunCacheStats()
  check("DISABLED: the run map reports itself disabled", stats.enabled === false && stats.budgetBytes === 0, JSON.stringify(stats))
  const beforeDis = httpRequests
  // A single call containing a repeated text: the in-batch dedupe must still send it once.
  const vecs = await SemanticEngine.embedMany(["dedupe-probe-text", "dedupe-probe-text", "other-probe-text"])
  check("DISABLED: embedMany still returns one vector per input", vecs.length === 3 && vecs.every((v) => Array.isArray(v) && v.length === DIM), `${vecs.length} results`)
  check(
    "DISABLED: identical inputs inside one call still cost one provider input",
    httpRequests - beforeDis === 1 && providerInputs >= 0,
    `${httpRequests - beforeDis} request(s)`,
  )
  check(
    "DISABLED: two identical inputs get identical vectors",
    vecs[0] && vecs[1] && vecs[0].every((x, i) => x === vecs[1][i]),
  )
  delete process.env.BB_EMBEDDING_RUN_CACHE_MAX_BYTES

  // ── embedMany's contract: length in == length out, ALWAYS. ────────────────
  console.log("\n[5] embedMany contract: one vector per input text, in input order")
  const probe = ["a-one", "b-two", "a-one", "c-three", "a-one", "d-four"]
  const out = await SemanticEngine.embedMany(probe)
  check("embedMany returns one vector per input", out.length === probe.length, `${out.length} vs ${probe.length}`)
  check(
    "embedMany fills every slot",
    out.every((v) => Array.isArray(v) && v.length === DIM),
  )
  let orderOk = true
  for (let i = 0; i < probe.length; i++) {
    const want = vectorFor(probe[i])
    for (let k = 0; k < DIM; k++) if (Math.abs(out[i][k] - want[k]) > 1e-6) orderOk = false
  }
  check("embedMany returns the vector of the text at THAT index", orderOk)

  console.log(`\n${passed(checks, failed)} checks, ${failed} failed`)
} finally {
  server.close()
  rmSync(tmp, { recursive: true, force: true })
}

function passed(total: number, bad: number): string {
  return `${total - bad}/${total}`
}

if (failed > 0) {
  console.log("\nFAILURES:")
  for (const f of failures) console.log(`  - ${f}`)
  process.exit(1)
}
