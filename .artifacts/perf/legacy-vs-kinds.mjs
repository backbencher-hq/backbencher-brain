import Database from "<corpus-root>/mcp/backbencher-brain/node_modules/better-sqlite3/lib/index.js"
const db = new Database("<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true, fileMustExist: true })
const PID = "7baab08fedaf7aa67a927f3908243a282e890c15"
const legacyStmt = db.prepare(`SELECT DISTINCT lower(symbol_type) t FROM brain_symbol WHERE project_id=? AND parameters IS NOT NULL AND trim(parameters)<>''`)
// warm
legacyStmt.all(PID)
for (let i = 0; i < 3; i++) { const a = performance.now(); const r = legacyStmt.all(PID); console.log("legacy", (performance.now()-a).toFixed(0), "ms", r.map(x=>x.t).join(",")) }
// only the kinds actually being rendered
const probe = db.prepare(`SELECT 1 AS hit FROM brain_symbol WHERE project_id=? AND symbol_type=? AND parameters IS NOT NULL AND parameters<>'' LIMIT 1`)
for (const kind of ["method","function","class","property","constructor"]) {
  const a = performance.now(); const r = probe.get(PID, kind); console.log("probe", kind, (performance.now()-a).toFixed(1), "ms", r ? "hit" : "miss")
}
