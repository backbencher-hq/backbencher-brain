// Read-only latency probe at the REAL index batch size. No DB writes.
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"

const cfgPath = "/home/ishaq2321/.bb/config.json"
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"))
const dbPath = "/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
const P = "1d3d57103be91b8f9716d70199fe28a3f39245d9"

const db = new DatabaseSync(dbPath, { readOnly: true })
const rows = db.prepare(`
  SELECT s.id, s.source_text FROM brain_symbol s
  LEFT JOIN brain_semantic_embedding e
    ON e.project_id = s.project_id AND e.entity_id = s.id AND e.embedding_model = ?
  WHERE s.project_id = ? AND e.entity_id IS NULL AND s.source_text IS NOT NULL
`).all(cfg.embedding_model, P)
const texts = rows.map(r => (r.source_text || "").slice(0, 4000))
console.log("pending snippets available:", texts.length)

const url = `${cfg.embedding_base_url}/embeddings`
async function probe(n, offset) {
  const input = texts.slice(offset, offset + n)
  const body = JSON.stringify({ model: cfg.embedding_model, input, encoding_format: "float", input_type: "passage" })
  const t0 = Date.now()
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.embedding_api_key}` },
      body,
      signal: AbortSignal.timeout(180_000),
    })
    const txt = await res.text()
    const ms = Date.now() - t0
    if (res.status !== 200) {
      console.log(`n=${n} offset=${offset}: HTTP ${res.status} in ${ms}ms :: ${txt.slice(0,160)}`)
      return { n, ok: false, status: res.status, ms }
    }
    const j = JSON.parse(txt)
    console.log(`n=${n} offset=${offset}: ok vectors=${j.data?.length} in ${ms}ms`)
    return { n, ok: true, status: 200, ms, vectors: j.data?.length }
  } catch (e) {
    console.log(`n=${n} offset=${offset}: FAILED in ${Date.now()-t0}ms :: ${String(e?.message).slice(0,160)}`)
    return { n, ok: false, error: String(e?.message), ms: Date.now()-t0 }
  }
}

const mode = process.argv[2] || "scale"
if (mode === "scale") {
  // Does latency scale with input count? same texts, increasing batch
  for (const n of [2, 25, 50, 100]) {
    await probe(n, 0)
  }
} else {
  // repeated 100-input batches = the real reconcile unit
  const results = []
  for (let i = 0; i < 8; i++) results.push(await probe(100, i * 100))
  const okMs = results.filter(r => r.ok).map(r => r.ms).sort((a,b)=>a-b)
  console.log("\n100-batch latencies ms:", okMs.join(", "))
  console.log("ok:", okMs.length, "/", results.length)
}
