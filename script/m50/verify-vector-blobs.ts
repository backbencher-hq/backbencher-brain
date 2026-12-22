// script/m50/verify-vector-blobs.ts — M50.A2 (#764) permanent gate.
//
// Governed surface: the dense-vector read accelerator added because bb_ask
// spent ~1.75s re-parsing JSON vectors + ~0.45s reading 260MB of JSON text per
// call on the real index (validation/m50/results/A2-ask-phases.json).
//
// Claims this gate makes falsifiable, on a REAL indexed fixture:
//   P1. Fresh schema carries embedding_blob; a pre-existing table without it
//       gains it via the additive migration (O(1), NULL for every old row).
//   P2. The indexer writes a blob for every dense vector it stores — correct
//       byte length (dimension x 4) and decodable back to the same numbers.
//   P3. Sparse rows (tfidf-v1) are NEVER given a blob — a blob would
//       misrepresent a token list as a dense vector.
//   P4. Legacy rows (blob NULL) answer exactly as they did before: identical
//       results/similarities through the JSON path.
//   P5. backfillEmbeddingBlobs promotes legacy dense rows in place, leaves
//       sparse rows alone, and reports remaining=0 when done.
//   P6. After promotion, the same query returns the SAME answers (the
//       accelerator may not change what bb_ask says).
//   P7. The blob is actually preferred: with every JSON vector made unreadable
//       but blobs intact, the search still answers from vectors (method
//       "vector") — a reader that ignored the blob would fall back to keyword.
//   M1. MUTATION: truncated blobs (dimension x 4 - 1 bytes) must be rejected
//       and answered from JSON — never decoded into garbage, never thrown.
//   M2. MUTATION: the column dropped entirely (readonly/legacy open) must still
//       answer from JSON.
//
// Hermetic by construction: the provider is replaced with a deterministic dense
// vector function, so this gate never touches the network. Provider behaviour
// itself is covered by m21/verify-embedding-queue.ts and m16.
//
// Runs under bun AND node/tsx.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
process.env.BB_DATA_DIR = mkdtempSync(path.join(tmpdir(), "bb-m50-blob-"))
const DIM = 32
const TEST_MODEL = "m50-test-dense-v1"
// The fixture embeds through a stubbed engine, so it must ALSO declare a
// provider configured — otherwise `planEmbeddingSpaces` correctly reports
// `configuredModel: null` and the read path takes the no-provider route before
// it ever reaches the vector scan this gate exists to test. These names the
// fixture's own model; nothing here contacts a network (the engine is stubbed
// below), and `parseEndpoint` only has to accept the base URL.
process.env.BB_EMBEDDING_BASE_URL = "http://127.0.0.1:1/v1"
process.env.BB_EMBEDDING_MODEL = TEST_MODEL
process.env.BB_EMBEDDING_API_KEY = "m50-fixture-key"

let pass = 0
let failed = 0
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    pass++
    console.log(`  ok ${name}`)
  } else {
    failed++
    console.log(`FAIL ${name}${detail ? ` :: ${detail}` : ""}`)
  }
}

/**
 * Deterministic dense vector for any text (no provider call). All vectors share
 * a fixed base direction plus a small per-text jitter, so their cosines sit
 * around 0.99 — well above the local-vector threshold (0.15) the real search
 * applies — while still ranking distinctly by text. This exercises the REAL
 * threshold/ranking path instead of a synthetic bypass.
 */
const BASE_VECTOR: number[] = (() => {
  let s = 12345
  const a: number[] = []
  for (let i = 0; i < DIM; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0
    a.push((s % 2000) / 1000 - 1)
  }
  return a
})()

function fakeVector(text: string): number[] {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  h = h >>> 0
  return BASE_VECTOR.map((b, i) => b + (((h >>> (i % 24)) & 15) - 7) * 0.003)
}

async function main() {
  const { getProjectId } = await import(path.join(ROOT, "src/cli/index"))
  const { indexProjectParallel, backfillEmbeddingBlobs, flushBackgroundEmbeddings } = await import(path.join(ROOT, "src/ast/parallel-indexer"))
  const { BrainDatabase } = await import(path.join(ROOT, "src/brain/database"))
  const { ensureSchema, ensureEmbeddingBlobColumn } = await import(path.join(ROOT, "src/brain/schema-ddl"))
  const { SemanticEngine } = await import(path.join(ROOT, "src/brain/semantic/engine"))
  const { semanticVectorSearch } = await import(path.join(ROOT, "src/intelligence/search/semantic-search"))
  const vb = await import(path.join(ROOT, "src/brain/semantic/vector-binary"))

  // ── hermetic provider: deterministic dense vectors, no network ───────────
  ;(SemanticEngine as any).embed = async (text: string) => fakeVector(text)
  ;(SemanticEngine as any).embedMany = async (texts: string[]) => texts.map(fakeVector)
  ;(SemanticEngine as any).getLastEmbeddingModel = () => TEST_MODEL

  const proj = mkdtempSync(path.join(tmpdir(), "bb-m50-blob-proj-"))
  mkdirSync(path.join(proj, "src"), { recursive: true })
  writeFileSync(path.join(proj, "src", "lib.ts"), `export function ledgerEntry(v: number): number { return v + 1 }\nexport function ledgerTotal(v: number): number { return v * 3 }\n`)
  writeFileSync(path.join(proj, "src", "app.ts"), `import { ledgerEntry, ledgerTotal } from "./lib"\nexport function ledgerFlow(v: number): number { return ledgerEntry(v) + ledgerTotal(v) }\nexport class LedgerService { balance(v: number): number { return ledgerFlow(v) } }\n`)
  writeFileSync(path.join(proj, "package.json"), JSON.stringify({ name: "m50-blob-fixture", version: "1.0.0" }))

  // ── P1: migration adds the column to a pre-existing table ───────────────
  const legacyDbPath = path.join(process.env.BB_DATA_DIR!, "legacy-probe.db")
  {
    // Build a table exactly as the pre-M50 DDL did (no embedding_blob), through
    // the repo's cross-runtime driver (better-sqlite3 under node, bun:sqlite
    // under bun) — the gate must run on both.
    const isBun = typeof (globalThis as any).Bun !== "undefined"
    const { openDatabase } = await import(path.join(ROOT, isBun ? "src/storage/db.bun.ts" : "src/storage/db.node.ts"))
    const db = openDatabase(legacyDbPath)
    db.exec(`CREATE TABLE brain_semantic_embedding (
      id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, entity_id TEXT NOT NULL,
      entity_type TEXT NOT NULL, embedding_model TEXT NOT NULL, embedding_vector TEXT NOT NULL,
      vector_dimension INTEGER NOT NULL, content_hash TEXT NOT NULL, semantic_context TEXT,
      similarity_threshold REAL DEFAULT 0.7, last_updated INTEGER NOT NULL,
      time_created INTEGER NOT NULL DEFAULT 0, time_updated INTEGER NOT NULL DEFAULT 0)`)
    db.run(
      "INSERT INTO brain_semantic_embedding (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, vector_dimension, content_hash, last_updated, time_created, time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      "x",
      "p",
      "e",
      "symbol",
      TEST_MODEL,
      JSON.stringify(fakeVector("legacy")),
      DIM,
      "h",
      1,
      1,
      1,
    )
    const colsBefore = (db.prepare("PRAGMA table_info(brain_semantic_embedding)").all() as any[]).map((c: any) => c.name)
    check("P1 pre-migration table has no embedding_blob", !colsBefore.includes("embedding_blob"), colsBefore.join(","))
    ensureEmbeddingBlobColumn(db as any)
    const colsAfter = (db.prepare("PRAGMA table_info(brain_semantic_embedding)").all() as any[]).map((c: any) => c.name)
    check("P1 migration adds embedding_blob", colsAfter.includes("embedding_blob"))
    const legacyValue = (db.prepare("SELECT embedding_blob b FROM brain_semantic_embedding WHERE id='x'").get() as any).b
    check("P1 existing rows read NULL (no fabricated vector)", legacyValue === null || legacyValue === undefined, String(legacyValue))
    // Idempotent: second call must not throw.
    ensureEmbeddingBlobColumn(db as any)
    check("P1 migration is idempotent", true)
    db.close()
  }

  // ── fixture project through the REAL indexer + embedding queue ──────────
  const pid = getProjectId(proj)
  const idx = await indexProjectParallel(pid as any, proj, { force: true, skipPostProcessing: true })
  check("fixture indexed", (idx?.successFiles ?? 0) >= 2, JSON.stringify({ f: idx?.successFiles, e: idx?.errors }))
  const flush = await flushBackgroundEmbeddings({ timeoutMs: 120_000 })
  check("embedding queue drained", flush.resolved === "drained", JSON.stringify(flush))

  const raw = await BrainDatabase.getRawInstance(pid as string)
  const denseRows = raw
    .prepare("SELECT rowid AS rowid, entity_id AS id, embedding_vector AS vector, embedding_blob AS blob, vector_dimension AS dim FROM brain_semantic_embedding WHERE project_id=? AND embedding_model=?")
    .all(pid, TEST_MODEL) as Array<{ rowid: number; id: string; vector: string; blob: any; dim: number }>
  check("P2 dense rows exist in fixture", denseRows.length > 0, `rows=${denseRows.length}`)

  // ── P2: every dense row got a correct-length, decodable blob ────────────
  // 2026-11-01 contract: dense vectors are stored ONCE as float32 — the JSON column is EMPTY for
  // these rows, so the old "compare blob to JSON numbers" check cannot run. It validates the blob
  // itself instead, and keeps a decoded map to materialise legacy JSON for the P4/P8 checks below.
  let badLen = 0
  let mismatched = 0
  const decodedByRowid = new Map<number, Float32Array>()
  for (const r of denseRows) {
    if (!r.blob) {
      badLen++
      continue
    }
    const bytes = r.blob instanceof Uint8Array ? r.blob.byteLength : -1
    if (bytes !== r.dim * 4) badLen++
    const decoded = vb.decodeVectorBlob(r.blob, r.dim)
    if (!decoded) {
      mismatched++
      continue
    }
    let finite = true
    let nonZero = false
    for (let i = 0; i < r.dim; i++) {
      if (!Number.isFinite(decoded[i])) finite = false
      if (decoded[i] !== 0) nonZero = true
    }
    if (!finite || !nonZero) mismatched++
    decodedByRowid.set(r.rowid, decoded)
  }
  check("P2 every dense row has dimension x 4 bytes", badLen === 0, `bad=${badLen}/${denseRows.length}`)
  check("P2 blob decodes to finite, non-zero values", mismatched === 0 && decodedByRowid.size === denseRows.length, `mismatch=${mismatched} decoded=${decodedByRowid.size}/${denseRows.length}`)
  check(
    "P2 dense rows keep the JSON column empty (one storage copy)",
    denseRows.every((r) => r.vector === ""),
    `nonEmpty=${denseRows.filter((r) => r.vector !== "").length}/${denseRows.length}`,
  )

  // ── P3: sparse rows never get a blob ───────────────────────────────────
  raw
    .prepare(
      "INSERT OR REPLACE INTO brain_semantic_embedding (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, embedding_blob, vector_dimension, content_hash, last_updated, time_created, time_updated) VALUES (?,?,?,?,?,?,NULL,?,?,?,?,?)",
    )
    .run("sparse-1:tfidf", pid, "sparse-1", "symbol", "tfidf-v1", JSON.stringify([1, 2, 3]), 3, "h", Date.now(), Date.now(), Date.now())
  const bfSparse = await backfillEmbeddingBlobs(pid as string, { budgetMs: 10_000 })
  const sparseBlob = (raw.prepare("SELECT embedding_blob b FROM brain_semantic_embedding WHERE id='sparse-1:tfidf'").get() as any).b
  check("P3 sparse row stays blob-free after backfill", sparseBlob === null, String(sparseBlob))
  check("P3 backfill does not report sparse rows as remaining", bfSparse.remaining === 0, JSON.stringify(bfSparse))

  // ── codec unit checks (falsifiable, no DB) ─────────────────────────────
  {
    const vals = [0.5, -1.25, 3.75, 1e-7]
    const buf = vb.encodeVectorBlob(vals)
    const dec = vb.decodeVectorBlob(buf, vals.length)
    check("U1 round-trip exact for float32-representable values", !!dec && vals.every((v, i) => dec![i] === Math.fround(v)), dec ? Array.from(dec).join(",") : "null")
    check("U2 short blob -> null (never garbage)", vb.decodeVectorBlob(buf.subarray(0, buf.byteLength - 1), vals.length) === null)
    check("U3 null/missing blob -> null", vb.decodeVectorBlob(null, 4) === null && vb.decodeVectorBlob(undefined, 4) === null)
    const scratch = new Float32Array(6)
    const jsonText = JSON.stringify([0.1, -0.2, 3, 4.5, -0.0009765625, 1e3])
    const n = vb.scanJsonVectorInto(jsonText, scratch)
    const parsed = JSON.parse(jsonText) as number[]
    let d = 0
    for (let i = 0; i < n; i++) d = Math.max(d, Math.abs(scratch[i] - Math.fround(parsed[i])))
    check("U4 JSON scanner is count- and value-faithful", n === 6 && d < 1e-6, `n=${n} delta=${d}`)
    check(
      "U5 malformed JSON vectors are rejected (0, never partial)",
      vb.scanJsonVectorInto('["a","b"]', scratch) === 0 &&
        vb.scanJsonVectorInto("[1,2,3", scratch) === 0 &&
        vb.scanJsonVectorInto("1,2,3", scratch) === 0 &&
        vb.scanJsonVectorInto("[1,2,]", scratch) === 0 &&
        vb.scanJsonVectorInto(JSON.stringify(new Array(10).fill(1)), scratch) === 0,
    )
  }

  // ── P4: legacy rows (blob stripped) answer through the JSON path ────────
  // Materialise the JSON form from each decoded blob: that is what a pre-2026-11-01 row looks like
  // (JSON present, blob NULL). Fresh rows no longer carry JSON, so this is the only way to exercise
  // the legacy fallback without a time machine.
  {
    const materialize = raw.prepare("UPDATE brain_semantic_embedding SET embedding_vector = ? WHERE rowid = ?")
    for (const [rowid, decoded] of decodedByRowid) materialize.run(JSON.stringify(Array.from(decoded)), rowid)
  }
  const baseline = await semanticVectorSearch(pid as string, "ledger flow", { maxResults: 5 })
  check("P4 baseline uses vectors", baseline.metadata.method === "vector" && baseline.results.length > 0, JSON.stringify(baseline.metadata))
  const sig = (r: any) => ({ results: baseline.results.map((x) => `${x.symbolName}@${x.file}#${x.line}`), sims: baseline.results.map((x) => Number(x.similarity.toFixed(6))) })

  raw.prepare("UPDATE brain_semantic_embedding SET embedding_blob = NULL WHERE project_id = ? AND embedding_model = ?").run(pid, TEST_MODEL)
  const legacy = await semanticVectorSearch(pid as string, "ledger flow", { maxResults: 5 })
  const legacySig = { results: legacy.results.map((x) => `${x.symbolName}@${x.file}#${x.line}`), sims: legacy.results.map((x) => Number(x.similarity.toFixed(6))) }
  check(
    "P4 legacy (JSON-only) rows answer identically",
    legacy.metadata.method === "vector" && JSON.stringify(sig(baseline)) === JSON.stringify(legacySig),
    `${JSON.stringify(sig(baseline))} vs ${JSON.stringify(legacySig)}`,
  )

  // ── P8: a READ is READ-ONLY and answers from JSON without promoting ────
  //
  // THIS CHECK USED TO ASSERT THE OPPOSITE, AND THE FEATURE IT ASSERTED DID NOT
  // EXIST. It required a semantic READ to promote legacy JSON-only rows into blobs
  // in the background ("no re-index"), which is what `src/brain/semantic/
  // vector-promote.ts` was written for. That call was removed when the answer path
  // became read-only (commit 2315bd0ed, "READ-ONLY ANSWER PATH"): the module was
  // left behind with no caller at all, and the promoter refuses a read-only handle
  // by its own first guard. So this check failed for a real reason and had been
  // failing since v0.2.4 — its committed 31/31 evidence was stale, not true.
  //
  // The contract that ships is the one worth gating: a read NEVER writes. It
  // answers correctly from the JSON vectors and leaves every row exactly as it
  // found it. That is also what keeps `bb_ask` usable against an index the caller
  // cannot write to (a shared or read-only store), which is the ability the
  // read-only change was made for.
  //
  // `bb index` still backfills blobs (the `vectorBlobs` post-phase), so a
  // pre-existing index gains the accelerator on the next index run rather than on
  // a query. That is the documented path, and P5 below proves it works.
  {
    // Let any earlier scheduled work settle, then strip synchronously so the
    // premise cannot race a timer.
    await new Promise((r) => setTimeout(r, 300))
    raw.prepare("UPDATE brain_semantic_embedding SET embedding_blob = NULL WHERE project_id = ? AND embedding_model = ?").run(pid, TEST_MODEL)
    const before = (raw.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id=? AND embedding_model=? AND embedding_blob IS NOT NULL").get(pid, TEST_MODEL) as any).c
    check("P8 fixture starts with no blobs (premise)", Number(before) === 0, `blobs=${before}`)
    const p8 = await semanticVectorSearch(pid as string, "ledger flow", { maxResults: 5 })
    // The read must still ANSWER: no blob is an accelerator gap, never a data gap.
    check("P8 the read answers from JSON with no blob present", p8.metadata.method === "vector" && p8.results.length > 0, JSON.stringify(p8.metadata))
    // THE CONTRACT: give the read its full settle window and prove it wrote NOTHING.
    await new Promise((r) => setTimeout(r, 1000))
    const afterCount = Number(
      (raw.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id=? AND embedding_model=? AND embedding_blob IS NOT NULL").get(pid, TEST_MODEL) as any).c,
    )
    check("P8 the read is READ-ONLY: it promoted nothing", afterCount === 0, `${afterCount} blob(s) appeared after the read`)
    // And the answer is identical before and after that window: a read cannot be
    // reading from state it also mutates.
    const p8again = await semanticVectorSearch(pid as string, "ledger flow", { maxResults: 5 })
    const same = JSON.stringify(p8.results.map((r: any) => `${r.symbolName}@${r.file}`)) ===
      JSON.stringify(p8again.results.map((r: any) => `${r.symbolName}@${r.file}`))
    check("P8 a repeated read returns the same answer (no self-mutation)", same, `${p8.results.length} vs ${p8again.results.length} result(s)`)
  }

  // ── P5: explicit backfill promotes exactly the dense legacy rows ───────
  raw.prepare("UPDATE brain_semantic_embedding SET embedding_blob = NULL WHERE project_id = ? AND embedding_model = ?").run(pid, TEST_MODEL)
  const bf = await backfillEmbeddingBlobs(pid as string, { budgetMs: 30_000 })
  const remaining = (raw.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id=? AND embedding_blob IS NULL AND embedding_model != 'tfidf-v1'").get(pid) as any).c
  check("P5 backfill promoted every dense row", bf.promoted === denseRows.length, JSON.stringify(bf))
  check("P5 remaining dense rows = 0", remaining === 0 && bf.remaining === 0, `remaining=${remaining}`)
  const reBlobbed = raw
    .prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id=? AND embedding_model=? AND embedding_blob IS NOT NULL AND LENGTH(embedding_blob) = vector_dimension * 4")
    .get(pid, TEST_MODEL) as any
  check("P5 re-promoted blobs have the right byte length", Number(reBlobbed.c) === denseRows.length, `c=${reBlobbed.c}`)

  // ── P6: answers unchanged after promotion ──────────────────────────────
  const promoted = await semanticVectorSearch(pid as string, "ledger flow", { maxResults: 5 })
  const promotedSig = { results: promoted.results.map((x) => `${x.symbolName}@${x.file}#${x.line}`), sims: promoted.results.map((x) => Number(x.similarity.toFixed(6))) }
  check("P6 accelerated answers identical to JSON answers", JSON.stringify(promotedSig) === JSON.stringify(legacySig), `${JSON.stringify(promotedSig)} vs ${JSON.stringify(legacySig)}`)

  // ── P7: the blob is actually preferred over JSON ───────────────────────
  raw.prepare("UPDATE brain_semantic_embedding SET embedding_vector = 'not-json' WHERE project_id = ? AND embedding_model = ?").run(pid, TEST_MODEL)
  const fromBlob = await semanticVectorSearch(pid as string, "ledger flow", { maxResults: 5 })
  check(
    "P7 with unreadable JSON, blobs still answer from vectors",
    fromBlob.metadata.method === "vector" && fromBlob.results.length > 0 && JSON.stringify({ results: fromBlob.results.map((x) => `${x.symbolName}@${x.file}#${x.line}`), sims: fromBlob.results.map((x) => Number(x.similarity.toFixed(6))) }) === JSON.stringify(promotedSig),
    `${fromBlob.metadata.method} fallback=${fromBlob.metadata.fallbackReason}`,
  )
  // Restore the JSON column to each row's real vector. Dense rows no longer carry JSON (2026-11-01
  // contract), so "the real vector" comes from the decoded blob validated in P2.
  {
    const restore = raw.prepare("UPDATE brain_semantic_embedding SET embedding_vector = ? WHERE project_id = ? AND entity_id = ? AND embedding_model = ?")
    for (const r of denseRows) {
      const decoded = decodedByRowid.get(r.rowid)
      if (!decoded) continue
      restore.run(JSON.stringify(Array.from(decoded)), pid, r.id, TEST_MODEL)
    }
  }

  // ── M1: truncated blob must be rejected, JSON must answer ──────────────
  raw.prepare("UPDATE brain_semantic_embedding SET embedding_blob = SUBSTR(embedding_blob, 1, LENGTH(embedding_blob) - 1) WHERE project_id = ? AND embedding_model = ?").run(pid, TEST_MODEL)
  // M1 relies on the JSON column being VALID (the fallback must answer from it)
  {
    const restore = raw.prepare("UPDATE brain_semantic_embedding SET embedding_vector = ? WHERE project_id = ? AND entity_id = ? AND embedding_model = ?")
    for (const r of denseRows) {
      const decoded = decodedByRowid.get(r.rowid)
      if (!decoded) continue
      restore.run(JSON.stringify(Array.from(decoded)), pid, r.id, TEST_MODEL)
    }
  }
  let mutFail = ""
  let m1: any = null
  try {
    m1 = await semanticVectorSearch(pid as string, "ledger flow", { maxResults: 5 })
  } catch (e: any) {
    mutFail = e?.message ?? String(e)
  }
  const m1LengthsOk = (raw.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id=? AND embedding_model=? AND embedding_blob IS NOT NULL AND LENGTH(embedding_blob) = vector_dimension*4").get(pid, TEST_MODEL) as any).c
  check("M1 truncated blobs exist (mutation applied)", Number(m1LengthsOk) === 0)
  check("M1 truncated blobs rejected, JSON path answers, no throw", mutFail === "" && m1?.metadata?.method === "vector" && m1.results.length > 0, mutFail || JSON.stringify(m1?.metadata))

  // ── M2: column dropped entirely must still answer ──────────────────────
  raw.prepare("UPDATE brain_semantic_embedding SET embedding_blob = NULL WHERE project_id = ? AND embedding_model = ?").run(pid, TEST_MODEL)
  raw.exec("ALTER TABLE brain_semantic_embedding DROP COLUMN embedding_blob")
  let m2: any = null
  let m2Err = ""
  try {
    m2 = await semanticVectorSearch(pid as string, "ledger flow", { maxResults: 5 })
  } catch (e: any) {
    m2Err = e?.message ?? String(e)
  }
  check("M2 without the column the search still answers from JSON", m2Err === "" && m2?.metadata?.method === "vector" && m2.results.length > 0, m2Err || JSON.stringify(m2?.metadata))

  // ── restore a conforming world (column back + rows promoted) ───────────
  ensureEmbeddingBlobColumn(raw)
  ensureSchema(raw)
  const bfRestore = await backfillEmbeddingBlobs(pid as string, { budgetMs: 30_000 })
  check("restore: dense rows re-promoted", bfRestore.remaining === 0, JSON.stringify(bfRestore))

  console.log(`\n${pass} passed, ${failed} failed`)
  // ── evidence stamp (M50.A5 pattern: every gate seals its run) ──────────
  try {
    const { execFileSync } = await import("node:child_process")
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()
    const dir = path.join(ROOT, "validation/m50/results")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      path.join(dir, "A2-vector-blobs.json"),
      JSON.stringify(
        {
          gate: "M50.A2-vector-blobs",
          issue: 764,
          milestone: "M50",
          at: new Date().toISOString(),
          commit,
          checks: pass + failed,
          passed: pass,
          failed,
          // Declared for the G2 self-test: this gate performs its own
          // mutations in-run (M1 truncated blobs, M2 column dropped) and
          // restores a conforming world afterwards.
          mutationChecks: ["M1 truncated blobs rejected + JSON answers", "M2 column absent -> JSON answers", "restore re-promotes every dense row"],
          verifierCommand: "npx tsx script/m50/verify-vector-blobs.ts",
          status: failed === 0 ? "verified" : "known-gap",
        },
        null,
        2,
      ) + "\n",
    )
  } catch {}
  try {
    BrainDatabase.closeAll()
  } catch {}
  rmSync(process.env.BB_DATA_DIR!, { recursive: true, force: true })
  rmSync(proj, { recursive: true, force: true })
  if (failed > 0) process.exit(1)
}

main().catch((e) => {
  console.error("FAIL", e && (e.stack || e.message))
  process.exit(1)
})
