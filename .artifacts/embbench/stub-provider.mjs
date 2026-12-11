// Deterministic local embedding provider for hermetic gate runs.
import http from "node:http"
const DIM = Number(process.env.STUB_DIM || 64)
function vec(text) {
  // stable pseudo-embedding: hash chars into DIM bins, normalized
  const v = new Array(DIM).fill(0)
  for (let i = 0; i < text.length; i++) v[(text.charCodeAt(i) * 31 + i) % DIM] += 1
  const n = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1
  return v.map((x) => x / n)
}
http.createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    try {
      const j = JSON.parse(body || "{}")
      const inputs = Array.isArray(j.input) ? j.input : [j.input]
      const data = inputs.map((t, i) => ({ object: "embedding", index: i, embedding: vec(String(t?.text ?? t ?? "")) }))
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ object: "list", data, model: process.env.STUB_MODEL || "stub-embed", usage: { total_tokens: 1 } }))
    } catch (e) {
      res.writeHead(400); res.end(JSON.stringify({ error: String(e) }))
    }
  })
}).listen(Number(process.env.STUB_PORT || 18765), "127.0.0.1")
