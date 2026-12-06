import Database from "better-sqlite3"
const target = process.argv[2]
const pid = process.argv[3]
if (!target || !pid) {
  console.error("usage: node rv-a3-check-replica.mjs <store-path> <projectId>")
  process.exit(2)
}
const raw = new Database(target, { readonly: true })

const embedRow = raw.prepare(`SELECT COUNT(DISTINCT entity_id) as count FROM brain_semantic_embedding WHERE project_id = ?`).get(pid)
const embedded = embedRow.count
const targetKinds = raw.prepare(`SELECT entity_type AS kind, COUNT(DISTINCT entity_id) AS c FROM brain_semantic_embedding WHERE project_id = ? GROUP BY entity_type ORDER BY c DESC`).all(pid)
let targetSymbols = 0
if (targetKinds.length > 0) {
  const ph = targetKinds.map(() => "?").join(",")
  targetSymbols = raw.prepare(`SELECT COUNT(*) as count FROM brain_symbol WHERE project_id = ? AND symbol_type IN (${ph})`).get(pid, ...targetKinds.map(k => String(k.kind))).count
}
const totalSymbols = raw.prepare("SELECT COUNT(*) c FROM brain_symbol WHERE project_id = ?").get(pid).c
const pct = targetSymbols > 0 ? (embedded / targetSymbols) * 100 : 0
const verdictOf = (p) => (p < 20 ? "error" : p < 50 ? "warn" : "ok")

const dense = raw.prepare("SELECT COUNT(DISTINCT entity_id) c FROM brain_semantic_embedding WHERE project_id = ? AND embedding_blob IS NOT NULL").get(pid).c
const byModel = raw.prepare("SELECT embedding_model m, COUNT(*) c, SUM(embedding_blob IS NOT NULL) readable FROM brain_semantic_embedding WHERE project_id=? GROUP BY 1").all(pid)
const densePct = targetSymbols > 0 ? (dense / targetSymbols) * 100 : 0

console.log("AS THE CHECK COMPUTES IT")
console.log("  embedded  = COUNT(DISTINCT entity_id) over every model :", embedded)
console.log("  targetSymbols (kind join)                              :", targetSymbols)
console.log("  pct                                                    :", pct.toFixed(2) + "%", "-> status:", verdictOf(pct))
console.log("")
console.log("GROUND TRUTH (a query can only read a dense blob)")
console.log("  rows by model :", JSON.stringify(byModel))
console.log("  readable dense DISTINCT entities :", dense)
console.log("  pct over the same targetSymbols  :", densePct.toFixed(2) + "%", "-> status SHOULD BE:", verdictOf(densePct))
console.log("  total symbols :", totalSymbols)
