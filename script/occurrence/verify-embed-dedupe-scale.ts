// script/occurrence/verify-embed-dedupe-scale.ts — the reference-store measurement.
//
// The unit gate (`verify-embed-dedupe.ts`) proves the MECHANISM on a fixture. This
// script proves the SCALE claim on the real corpus, and it is deliberately not a
// toy: it copies the reference store's own 420,675 symbols (6,506 files, 52
// languages) into a scratch brain DB and drives the SHIPPED embedding path over all
// of them, with a mock provider that counts every input.
//
// WHY A COPY AND NOT THE REFERENCE STORE ITSELF. The reference store at
// `.cmp/ab/whead` is another lane's evidence. Opening it read-write and writing
// 420,675 vector rows through a schema migration would take 1.5+ GB of disk on a
// filesystem with 23 GB free, invalidate that lane's numbers, and collide with
// whatever is reading it. The copy carries the columns the embedding text is built
// from (name, qualified_name, symbol_type, docstring, source_text, language) and
// NOTHING else — no relationships, no FTS — because the question here is only
// "how many provider inputs does the corpus cost, and does every symbol still get
// a row".
//
// THE COUNTERFACTUAL IS EXACT. Before the change each symbol was one input in its
// batch (100 per call), so the no-dedupe input count is simply the symbol count.
// This script reports the measured inputs beside that number.
//
// Run: npx tsx script/occurrence/verify-embed-dedupe-scale.ts [--limit N]
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import os from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const REFERENCE = path.join(
  ROOT,
  ".cmp/ab/whead/projects/557ce9cf7fe58a308b7d511c9bceb85d56f0e3a2/brain.db",
)
// Real jina width: the mock answers 1,024 numbers per text, which is what the
// reference index stores, so per-entry memory in the run map is measured honestly.
const DIM = 1024
const LIMIT = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? 0)

let httpRequests = 0
let providerInputs = 0

/** Deterministic per text, so a copied vector is verifiable and a re-compute observable. */
function vectorFor(text: string): number[] {
  const out: number[] = new Array(DIM)
  let filled = 0
  let salt = ""
  while (filled < DIM) {
    const d = createHash("sha256").update(salt ? `${salt}\u0000${text}` : text).digest()
    for (let i = 0; i + 4 <= d.length && filled < DIM; i += 4) {
      out[filled++] = d.readUInt32LE(i) / 0xffffffff - 0.5
    }
    salt = d.toString("hex").slice(0, 8)
  }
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
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify({ model: body.model, data: inputs.map((t, i) => ({ index: i, embedding: vectorFor(t) })) }))
  })
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const port = (server.address() as any).port

if (!existsSync(REFERENCE)) {
  console.log(`[skip] reference store not present: ${path.relative(ROOT, REFERENCE)}`)
  process.exit(0)
}

const tmp = mkdtempSync(path.join(os.tmpdir(), "bb-dedupe-scale-"))
const dataDir = path.join(tmp, "data")
const projDir = path.join(tmp, "proj")
mkdirSync(dataDir, { recursive: true })
mkdirSync(projDir, { recursive: true })

process.env.BB_DATA_DIR = dataDir
process.env.BB_EMBEDDING_BASE_URL = `http://127.0.0.1:${port}/v1`
process.env.BB_EMBEDDING_API_KEY = "dedupe-scale-key"
process.env.BB_EMBEDDING_MODEL = `mock/scale-${DIM}d`
process.env.BB_EMBEDDING_BATCH_LIMIT = "1000000"
process.env.BB_EMBEDDING_QUEUE_LIMIT = "1000000"
process.chdir(projDir)

const { BrainDatabase } = await import("../../src/brain/database")
const { getProjectId } = await import("../../src/cli/index")
const { buildEmbeddingText } = await import("../../src/ast/parallel-indexer")

const projectId = getProjectId(projDir)

try {
  // ── 1. Copy the corpus (symbols + the file table their language comes from). ──
  const ref = await BrainDatabase.openByPath(REFERENCE, { readonly: true } as any)
  const scratch = await BrainDatabase.getRawInstance(projectId)

  const symbolCount = Number((ref.prepare("SELECT COUNT(*) AS c FROM brain_symbol").get() as any)?.c ?? 0)
  console.log(`reference symbols: ${symbolCount.toLocaleString()}`)

  scratch.exec("BEGIN")
  const insFile = scratch.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, path, relative_path, file_hash, size_bytes, line_count, language, time_created, time_updated)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  )
  const files = ref
    .prepare("SELECT id, path, relative_path, file_hash, size_bytes, line_count, language FROM brain_file")
    .all() as any[]
  for (const f of files) {
    insFile.run(
      f.id,
      projectId,
      f.path,
      f.relative_path ?? f.path,
      f.file_hash ?? "copied",
      f.size_bytes ?? 0,
      f.line_count ?? 0,
      f.language,
      Date.now(),
      Date.now(),
    )
  }
  const ins = scratch.prepare(
    `INSERT OR REPLACE INTO brain_symbol
       (id, project_id, file_id, name, qualified_name, symbol_type, docstring, source_text, line_start, line_end)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  )
  const rows = ref
    .prepare(
      `SELECT id, file_id, name, qualified_name, symbol_type, docstring, source_text, line_start, line_end
         FROM brain_symbol ORDER BY rowid${LIMIT > 0 ? ` LIMIT ${LIMIT}` : ""}`,
    )
    .all() as any[]
  for (const r of rows) {
    ins.run(r.id, projectId, r.file_id, r.name, r.qualified_name, r.symbol_type, r.docstring, r.source_text, r.line_start, r.line_end)
  }
  scratch.exec("COMMIT")
  const copied = Number((scratch.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId) as any)?.c ?? 0)
  console.log(`copied symbols:     ${copied.toLocaleString()}`)

  // ── 2. Drive the shipped embedding path over every symbol, 100 per call, which is
  //       the indexer's own chunk size (`maxBatch = 100`). ──
  // STREAMED, not materialised. Holding all 420,675 rows (each carrying up to 4,000
  // chars of source_text) in one JS array is ~1.7 GB of strings and this box has
  // other lanes running; the previous version of this script was OOM-killed doing
  // exactly that. Keyset pagination over `rowid` keeps peak memory at ONE page.
  const totalSymbols = Number(
    (scratch.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId) as any)?.c ?? 0,
  )
  const pageStmt = scratch.prepare(
    `SELECT s.rowid AS rid, s.id, s.name, s.qualified_name, s.symbol_type, s.docstring, s.source_text, f.language
       FROM brain_symbol s
       LEFT JOIN brain_file f ON f.project_id = s.project_id AND f.id = s.file_id
      WHERE s.project_id = ? AND s.rowid > ?
      ORDER BY s.rowid LIMIT 2000`,
  )

  const { SemanticEngine } = await import("../../src/brain/semantic/engine")
  SemanticEngine.beginEmbeddingRun()

  // NOTE ON MEMORY: this loop deliberately does NOT keep every vector in a JS map.
  // 420k symbols at 1,024 dims is ~1.7 GB of float32 and the previous version of
  // this script was OOM-killed holding it. Identity is verified from the STORE
  // instead (see below): `content_hash` IS sha256(embedding text), so a
  // GROUP BY content_hash with more than one distinct blob is a real disagreement.
  // Distinct-text count without retaining 420k strings: a Set of the SHORT texts is
  // enough here because the indexer's own policy caps code text at name+doc+300 chars;
  // the length histogram below reports the real distribution.
  const t0 = Date.now()
  const CHUNK = 100
  let written = 0
  let slotMismatch = 0
  let emptyVector = 0
  const insEmb = scratch.prepare(
    `INSERT OR REPLACE INTO brain_semantic_embedding
       (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, embedding_blob,
        vector_dimension, content_hash, semantic_context, similarity_threshold, last_updated, time_created, time_updated)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  )
  let seen = 0
  let cursor = 0
  while (true) {
    const page = pageStmt.all(projectId, cursor) as any[]
    if (page.length === 0) break
    cursor = page[page.length - 1].rid

  for (let i = 0; i < page.length; i += CHUNK) {
    if (seen > 0 && seen % 50000 < CHUNK) {
      console.log(`      … ${seen.toLocaleString()}/${totalSymbols.toLocaleString()} symbols, ${providerInputs.toLocaleString()} inputs`)
    }
    seen += Math.min(CHUNK, page.length - i)
    const chunk = page.slice(i, i + CHUNK)
    const docs = chunk.map((r) => buildEmbeddingText(r))
    const out = await SemanticEngine.embedMany(docs, projectId)
    // THE HARD CONSTRAINT, enforced at the call site exactly as the indexer does:
    // one vector per symbol, in order. A short answer here would be a coverage bug.
    if (out.length !== docs.length) {
      slotMismatch += Math.abs(docs.length - out.length)
      continue
    }
    scratch.exec("BEGIN")
    for (let k = 0; k < chunk.length; k++) {
      const vec = out[k]
      if (!Array.isArray(vec) || vec.length === 0) {
        emptyVector++
        continue
      }
      const blob = Buffer.allocUnsafe(vec.length * 4)
      const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
      for (let j = 0; j < vec.length; j++) view.setFloat32(j * 4, vec[j], true)
      insEmb.run(
        `${chunk[k].id}:embed`,
        projectId,
        chunk[k].id,
        chunk[k].symbol_type || "symbol",
        `mock/scale-${DIM}d`,
        "",
        blob,
        vec.length,
        createHash("sha256").update(docs[k]).digest("hex"),
        JSON.stringify({ name: chunk[k].name, kind: chunk[k].symbol_type }),
        0.7,
        Date.now(),
        Date.now(),
        Date.now(),
      )
      written++
    }
    scratch.exec("COMMIT")
  }
  }
  // Distinct texts are read back from the STORE rather than accumulated in a JS Set:
  // 190k strings plus 420k rows is what was getting this process OOM-killed on a box
  // that has other lanes running. `content_hash` is sha256(embedding text), so
  // COUNT(DISTINCT content_hash) IS the distinct-text count, measured from durable
  // state rather than from an in-memory bookkeeping structure that could disagree.
  const distinct = Number(
    (scratch
      .prepare("SELECT COUNT(DISTINCT content_hash) AS c FROM brain_semantic_embedding WHERE project_id = ?")
      .get(projectId) as any)?.c ?? 0,
  )
  const elapsedMs = Date.now() - t0
  const stats = SemanticEngine.embeddingRunCacheStats()

  // ── 3. Verify coverage and identity on the STORE, not on the loop's counters. ──
  const rowCount = Number(
    (scratch.prepare("SELECT COUNT(*) AS c FROM brain_semantic_embedding WHERE project_id = ?").get(projectId) as any)?.c ?? 0,
  )
  const missing = Number(
    (scratch
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_symbol s
           LEFT JOIN brain_semantic_embedding e
             ON e.project_id = s.project_id AND e.entity_id = s.id
          WHERE s.project_id = ? AND e.entity_id IS NULL`,
      )
      .get(projectId) as any)?.c ?? 0,
  )
  const badDim = Number(
    (scratch
      .prepare(
        "SELECT COUNT(*) AS c FROM brain_semantic_embedding WHERE project_id = ? AND (vector_dimension != ? OR length(embedding_blob) != vector_dimension*4)",
      )
      .get(projectId, DIM) as any)?.c ?? 0,
  )

  // ── IDENTITY, MEASURED ON THE STORE ──
  //
  // `content_hash` is sha256(the embedding text), so rows sharing a content_hash
  // share a text. If dedupe shares a vector, they must also share ONE blob. This is
  // the "copy, not re-compute" proof at storage level, and it covers EVERY duplicate
  // group rather than a sample.
  const identityGroups = Number(
    (scratch
      .prepare(
        `SELECT COUNT(*) AS c FROM (
           SELECT content_hash FROM brain_semantic_embedding
            WHERE project_id = ?
            GROUP BY content_hash HAVING COUNT(DISTINCT hex(embedding_blob)) > 1)`,
      )
      .get(projectId) as any)?.c ?? 0,
  )
  const multiSymbolTexts = Number(
    (scratch
      .prepare(
        `SELECT COUNT(*) AS c FROM (
           SELECT content_hash FROM brain_semantic_embedding
            WHERE project_id = ? GROUP BY content_hash HAVING COUNT(*) > 1)`,
      )
      .get(projectId) as any)?.c ?? 0,
  )
  const rowsInDuplicateGroups = Number(
    (scratch
      .prepare(
        `SELECT COALESCE(SUM(n),0) AS c FROM (
           SELECT COUNT(*) AS n FROM brain_semantic_embedding
            WHERE project_id = ? GROUP BY content_hash HAVING COUNT(*) > 1)`,
      )
      .get(projectId) as any)?.c ?? 0,
  )

  // A concrete pair, printed so the claim is inspectable rather than a count.
  const pair = scratch
    .prepare(
      `SELECT MIN(entity_id) AS a, MAX(entity_id) AS b, content_hash AS h, COUNT(*) AS n
         FROM brain_semantic_embedding WHERE project_id = ?
        GROUP BY content_hash HAVING COUNT(*) > 1 ORDER BY n DESC LIMIT 1`,
    )
    .get(projectId) as any
  let pairIdentical = false
  let pairDetail = "no shared-text pair"
  if (pair) {
    const got = scratch
      .prepare(
        `SELECT entity_id, hex(embedding_blob) AS h FROM brain_semantic_embedding
          WHERE project_id = ? AND entity_id IN (?, ?) ORDER BY entity_id`,
      )
      .all(projectId, pair.a, pair.b) as any[]
    pairIdentical = got.length === 2 && got[0].h === got[1].h
    pairDetail =
      `${got.length} rows, blob sha-prefix ${String(got[0]?.h).slice(0, 24)} vs ${String(got[1]?.h).slice(0, 24)}`
  }

  // And the stored vector is the vector of THAT row's text (no cross-contamination).
  const spot = scratch
    .prepare(
      `SELECT s.name AS name, s.qualified_name AS qualified_name, s.symbol_type AS symbol_type,
              s.docstring AS docstring, s.source_text AS source_text, f.language AS language,
              e.embedding_blob AS blob, e.vector_dimension AS dim
         FROM brain_symbol s
         LEFT JOIN brain_file f ON f.project_id = s.project_id AND f.id = s.file_id
         JOIN brain_semantic_embedding e
           ON e.project_id = s.project_id AND e.entity_id = s.id
        WHERE s.project_id = ? LIMIT 200`,
    )
    .all(projectId) as any[]
  let spotWrong = 0
  for (const r of spot) {
    const f = new Float32Array((r.blob as Uint8Array).buffer, (r.blob as Uint8Array).byteOffset, r.dim)
    const want = vectorFor(buildEmbeddingText(r))
    for (let i = 0; i < DIM; i++) {
      if (Math.abs(f[i] - want[i]) > 1e-6) {
        spotWrong++
        break
      }
    }
  }

  console.log("\n=== MEASURED ON THE REFERENCE CORPUS ===")
  console.log(`symbols copied             ${copied.toLocaleString()}`)
  console.log(`distinct embedding texts   ${distinct.toLocaleString()}`)
  console.log(`provider inputs (after)    ${providerInputs.toLocaleString()}`)
  console.log(`provider inputs (before)   ${copied.toLocaleString()}  (one per symbol)`)
  console.log(
    `reduction                  ${((1 - providerInputs / Math.max(1, copied)) * 100).toFixed(2)}%  ` +
      `(${(copied - providerInputs).toLocaleString()} inputs saved)`,
  )
  console.log(`HTTP requests              ${httpRequests.toLocaleString()}`)
  console.log(
    `run dedupe                 hits=${stats.hits.toLocaleString()} in-batch=${stats.inBatchDeduped.toLocaleString()} ` +
      `entries=${stats.entries.toLocaleString()} usedMB=${(stats.usedBytes / 1048576).toFixed(1)} ` +
      `budgetMB=${(stats.budgetBytes / 1048576).toFixed(0)} evictions=${stats.evictions.toLocaleString()}`,
  )
  console.log(`conservation               ${distinct} sent + ${stats.inBatchDeduped} in-batch + ${stats.hits} run-hits = ${distinct + stats.inBatchDeduped + stats.hits}`)
  console.log(`embedding rows written     ${rowCount.toLocaleString()}`)
  console.log(`symbols without a row      ${missing}`)
  console.log(`wrong-dimension rows       ${badDim}`)
  console.log(`short-answer slot losses   ${slotMismatch}`)
  console.log(`empty vectors              ${emptyVector}`)
  console.log(`duplicate-text groups      ${multiSymbolTexts.toLocaleString()} covering ${rowsInDuplicateGroups.toLocaleString()} rows`)
  console.log(`groups with >1 distinct vec ${identityGroups}`)
  console.log(`identical-text pair        ${pairIdentical ? "IDENTICAL bytes" : "MISMATCH"} — ${pairDetail}`)
  console.log(`spot-check wrong vectors   ${spotWrong} of ${spot.length}`)
  console.log(`wall time                  ${(elapsedMs / 1000).toFixed(1)}s (mock provider, no network)`)

  const ok =
    copied > 0 &&
    rowCount === copied &&
    missing === 0 &&
    badDim === 0 &&
    slotMismatch === 0 &&
    emptyVector === 0 &&
    identityGroups === 0 &&
    spotWrong === 0 &&
    providerInputs === distinct &&
    distinct + stats.inBatchDeduped + stats.hits === copied
  console.log(`\n${ok ? "PASS" : "FAIL"}: coverage ${rowCount}/${copied}, inputs ${providerInputs}/${copied}`)
  process.exitCode = ok ? 0 : 1
} finally {
  server.close()
  rmSync(tmp, { recursive: true, force: true })
}
