import Database from "<corpus-root>/mcp/backbencher-brain/node_modules/better-sqlite3/lib/index.js"
const db = new Database("<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db", { readonly: true, fileMustExist: true })
const PID = "1d3d57103be91b8f9716d70199fe28a3f39245d9"
const types = process.argv.slice(2).length ? process.argv.slice(2) : ["function","method","constructor","macro","class","property","interface"]
for (const t of types) {
  const sql = `SELECT 1 FROM brain_symbol WHERE project_id=? AND symbol_type=? AND parameters IS NOT NULL AND trim(parameters)<>'' LIMIT 1`
  const t0 = performance.now()
  const r = db.prepare(sql).get(PID, t)
  console.log(t.padEnd(14), (performance.now()-t0).toFixed(1).padStart(8), "ms", r ? "has-params" : "none")
}
db.close()
