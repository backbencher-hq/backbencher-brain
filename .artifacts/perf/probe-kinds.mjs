import Database from "<corpus-root>/mcp/backbencher-brain/node_modules/better-sqlite3/lib/index.js"
const db = new Database("<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true, fileMustExist: true })
const PID = "7baab08fedaf7aa67a927f3908243a282e890c15"
const kinds = db.prepare(`SELECT DISTINCT symbol_type t FROM brain_symbol WHERE project_id=?`).all(PID)
const probe = db.prepare(`SELECT 1 AS hit FROM brain_symbol WHERE project_id=? AND symbol_type=? AND parameters IS NOT NULL AND parameters<>'' LIMIT 1`)
let total = 0
for (const { t } of kinds) {
  const a = performance.now(); probe.get(PID, t); const d = performance.now() - a
  total += d
  const cnt = db.prepare(`SELECT count(*) c FROM brain_symbol WHERE project_id=? AND symbol_type=?`).get(PID, t).c
  console.log(String(t).padEnd(16), d.toFixed(1).padStart(8), "ms", String(cnt).padStart(8), "rows")
}
console.log("TOTAL", total.toFixed(0), "ms")
