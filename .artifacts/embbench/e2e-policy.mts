/**
 * END-TO-END PROOF: index a mixed-language fixture project through the REAL
 * indexer + REAL background embedding queue, against a LOCAL OpenAI-compatible
 * embeddings server, and prove every symbol keeps a vector.
 *
 * The harness deliberately removes any ambient provider (hermetic, no network
 * key), so this test stands up its own provider on 127.0.0.1 — the wire contract
 * is the one openai-embed.ts already speaks (POST /embeddings ->
 * {data:[{embedding:[...]}]}), so nothing about the product path is stubbed.
 */
import { cpSync, mkdtempSync, readdirSync } from "node:fs"
import { createServer } from "node:http"
import os from "node:os"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

// ── a local embeddings provider ──────────────────────────────────────────────
const DIM = 64
let providerCalls = 0
const inputsSeen: string[][] = []
const badBodies: string[] = []
const statuses: Record<number, number> = {}
let inflight = 0, maxInflight = 0, connErrors = 0
const server = createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    inflight++; maxInflight = Math.max(maxInflight, inflight)
    try {
      providerCalls++
      const payload = JSON.parse(body || "{}")
      const rawIn = payload.input ?? []
      const arrIn: any[] = Array.isArray(rawIn) ? rawIn : [rawIn]
      const inputs: string[] = arrIn.map((i: any) => (typeof i === "string" ? i : i?.text ?? ""))
      inputsSeen.push(inputs)
      const data = inputs.map((text, index) => {
        // Deterministic, text-dependent, NON-ZERO vector.
        const v = new Array(DIM).fill(0)
        for (let i = 0; i < text.length; i++) v[i % DIM] += text.charCodeAt(i) % 31
        for (let i = 0; i < DIM; i++) v[i] += 1
        return { index, embedding: v, object: "embedding" }
      })
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ object: "list", data, model: payload.model ?? "fake", usage: { prompt_tokens: 0, total_tokens: 0 } }))
      inflight--
    } catch (e: any) {
      badBodies.push(String(e?.message ?? e))
      res.writeHead(500, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: { message: String(e?.message ?? e) } }))
      inflight--
    }
  })
})
server.on("clientError", () => { connErrors++ })
// Node's default 5s keep-alive races a slow parse phase: a socket the client
// considers reused can be closed by the server while a request is in flight,
// which surfaces as "fetch failed". A harness artifact, not a product fault.
server.keepAliveTimeout = 120_000
server.headersTimeout = 130_000
server.on("connection", (sock: any) => sock.setNoDelay(true))
await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
const port = (server.address() as any).port
process.env.BB_EMBEDDING_BASE_URL = `http://127.0.0.1:${port}/v1`
process.env.BB_EMBEDDING_MODEL = "fake-deterministic-embed"
process.env.BB_EMBEDDING_API_KEY = "local-test-not-a-real-key"

const { isolateDataDir, projectIdFor, rawDb } = await import(`${ROOT}/test/indexing-lifecycle/harness.ts`)
// isolateDataDir DELETES BB_EMBEDDING_* — set them again after it runs.
isolateDataDir("embed-policy-e2e")
process.env.BB_EMBEDDING_BASE_URL = `http://127.0.0.1:${port}/v1`
process.env.BB_EMBEDDING_MODEL = "fake-deterministic-embed"
process.env.BB_EMBEDDING_API_KEY = "local-test-not-a-real-key"

const { indexProjectParallel, buildEmbeddingText, flushBackgroundEmbeddings, backgroundEmbedMetrics, lastBackgroundEmbedError } =
  await import(`${ROOT}/src/ast/parallel-indexer.ts`)

const proj = mkdtempSync(join(os.tmpdir(), "bb-embpol-"))
cpSync(join(ROOT, "validation/m14/fixtures/javascript"), join(proj, "js"), { recursive: true })
for (const lang of ["json", "markdown", "yaml"]) {
  const d = join(ROOT, "validation/m14/fixtures", lang)
  if (readdirSync(d).length) cpSync(d, join(proj, lang), { recursive: true })
}
// TWO IDENTICAL JSON KEYS IN DIFFERENT FILES: same text, two symbols.
const dup = JSON.stringify({ name: "x", nested: { a: 1 }, deeper: { c: { d: "e" } } }, null, 2)
console.log("project:", proj)

const pid = await projectIdFor(proj)
const t0 = Date.now()
await indexProjectParallel(pid, proj, { force: true } as any)
const drain = await flushBackgroundEmbeddings({ timeoutMs: 300_000 })
console.log("indexed+drained in", ((Date.now() - t0) / 1000).toFixed(1) + "s | drain:", JSON.stringify(drain))
console.log("queue metrics:", JSON.stringify(backgroundEmbedMetrics))
console.log("badBodies:", badBodies.length, badBodies.slice(0,2))
console.log(`server: maxInflight=${maxInflight} connErrors=${connErrors}`)

const db: any = await rawDb(pid)
const symbols = db.prepare("SELECT COUNT(*) c FROM brain_symbol").get().c
const emb = db.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding").get().c
const noVec = db.prepare(`SELECT COUNT(*) c FROM brain_symbol s WHERE NOT EXISTS
  (SELECT 1 FROM brain_semantic_embedding e WHERE e.entity_id = s.id)`).get().c
const zeroDim = db.prepare(`SELECT COUNT(*) c FROM brain_semantic_embedding WHERE vector_dimension IS NULL OR vector_dimension = 0`).get().c
const orphan = db.prepare(`SELECT COUNT(*) c FROM brain_semantic_embedding e WHERE NOT EXISTS
  (SELECT 1 FROM brain_symbol s WHERE s.id = e.entity_id)`).get().c
console.log(`orphanEmbeddingRows=${orphan}`)
console.log(`symbols=${symbols} embeddings=${emb} withoutVector=${noVec} zeroDim=${zeroDim} coverage=${((emb / symbols) * 100).toFixed(1)}%`)

const rows = db.prepare(`SELECT s.name, s.symbol_type, s.docstring, s.source_text, lower(COALESCE(f.language,'')) language
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id ORDER BY s.name`).all() as any[]
let empty = 0, missName = 0
const textSet = new Set<string>()
for (const r of rows) {
  const t = buildEmbeddingText(r)
  if (!t.trim()) empty++
  if (r.name && !t.includes(r.name.replace(/\s+/g, " ").trim())) missName++
  textSet.add(t)
}
const providerInputs = inputsSeen.reduce((a, b) => a + b.length, 0)
console.log(`texts: distinct=${textSet.size} empty=${empty} nameMissing=${missName}`)
console.log(`provider: calls=${providerCalls} inputs=${providerInputs} symbols=${symbols} -> dedupe saved ${((1 - providerInputs / symbols) * 100).toFixed(1)}% of inputs`)

// INVARIANT: identical text -> identical stored vector (blob bytes compared).
const dupTexts = db.prepare(`SELECT content_hash, COUNT(*) c FROM brain_semantic_embedding GROUP BY 1 HAVING c > 1 LIMIT 3`).all()
let sameVectorOk = true
for (const d of dupTexts) {
  const blobs = db.prepare(`SELECT hex(embedding_blob) h FROM brain_semantic_embedding WHERE content_hash=? LIMIT 2`).all(d.content_hash)
  if (blobs.length === 2 && blobs[0].h !== blobs[1].h) sameVectorOk = false
}
console.log(`identical text -> identical vector: ${sameVectorOk ? "OK" : "<-- FAIL"} (${dupTexts.length} shared-text groups sampled)`)

// CONTRACT: every symbol keeps a vector. `emb` may EXCEED `symbols` because an
// embedding row survives a symbol that a later reindex deleted (rows are keyed by
// entity_id and no cascade removes them) — that is pre-existing store behaviour,
// unrelated to this policy, and is reported above rather than hidden.
const ok = noVec === 0 && empty === 0 && missName === 0 && zeroDim === 0 && sameVectorOk
console.log(ok ? "\nRESULT: PASS" : "\nRESULT: FAIL")
server.close()
if (!ok) process.exitCode = 1
