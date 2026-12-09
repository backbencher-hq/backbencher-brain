// Quantify a vector difference: float32 rounding vs real drift.
import Database from "better-sqlite3"
const [aPath, bPath] = process.argv.slice(2)
const A = new Database(aPath, { readonly: true })
const B = new Database(bPath, { readonly: true })
const cols = (A.prepare(`PRAGMA table_xinfo("brain_semantic_embedding")`).all() as any[]).filter((c:any)=>c.hidden!==1).map((c:any)=>c.name)
console.log("cols:", cols.join(","))
const rows = A.prepare(`SELECT * FROM brain_semantic_embedding`).all() as any[]
const bRows = new Map((B.prepare(`SELECT * FROM brain_semantic_embedding`).all() as any[]).map((r:any)=>[r.id, r]))
for (const r of rows) {
  const b = bRows.get(r.id); if (!b) continue
  const va = r.embedding_blob ?? r.embedding ?? r.vector, vb = b.embedding_blob ?? b.embedding ?? b.vector
  const fa = new Float32Array(va.buffer ? va.buffer.slice(va.byteOffset, va.byteOffset+va.byteLength) : va)
  const fb = new Float32Array(vb.buffer ? vb.buffer.slice(vb.byteOffset, vb.byteOffset+vb.byteLength) : vb)
  let maxd = 0, nd = 0, sum = 0
  for (let i = 0; i < fa.length; i++) { const d = Math.abs(fa[i]-fb[i]); if (d > 0) nd++; maxd = Math.max(maxd, d); sum += d }
  console.log(`${String(r.id).slice(-42)} dim=${fa.length} changedDims=${nd} maxAbsDiff=${maxd.toExponential(2)} meanAbsDiff=${(sum/fa.length).toExponential(2)}`)
}
