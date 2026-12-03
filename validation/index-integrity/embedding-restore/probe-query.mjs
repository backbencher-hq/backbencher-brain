// READ-PATH latency: bb_ask embeds ONE query text under EMBEDDING_WAIT_CEILING_MS=2000.
import { readFileSync } from "node:fs"
const cfg = JSON.parse(readFileSync("/home/ishaq2321/.bb/config.json","utf8"))
const url = `${cfg.embedding_base_url}/embeddings`
const qs = ["how does the embedding reconcile pass backfill symbols",
            "where is the wait ceiling applied",
            "what writes vector blobs",
            "which function resolves relationships",
            "how is content safety 422 handled",
            "where is the index status recorded"]
const ms = []
for (const q of qs) {
  const t0 = Date.now()
  try {
    const res = await fetch(url, { method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${cfg.embedding_api_key}`},
      body: JSON.stringify({ model: cfg.embedding_model, input: q, encoding_format:"float", input_type:"query" }),
      signal: AbortSignal.timeout(120000) })
    await res.text()
    ms.push({ ok: res.status===200, status: res.status, ms: Date.now()-t0 })
  } catch(e) { ms.push({ ok:false, status:0, ms: Date.now()-t0 }) }
}
const ok = ms.filter(r=>r.ok).map(r=>r.ms).sort((a,b)=>a-b)
const pct = p => ok.length ? ok[Math.min(ok.length-1, Math.floor(p/100*ok.length))] : null
console.log("single-query trials:", JSON.stringify(ms))
console.log(`n=${ok.length} p50=${pct(50)}ms p90=${pct(90)}ms p95=${pct(95)}ms max=${ok[ok.length-1]}ms min=${ok[0]}ms`)
console.log(`under 2000ms ceiling: ${ok.filter(x=>x<=2000).length}/${ok.length}`)
console.log(`ceiling needed for p95: ${pct(95)}ms (hard max 60000, settable via BB_EMBEDDING_TIMEOUT_MS)`)
