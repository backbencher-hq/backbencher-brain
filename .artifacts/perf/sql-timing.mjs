// Patch better-sqlite3 to record per-statement time, then run one tool handler.
import Database from "<corpus-root>/mcp/backbencher-brain/node_modules/better-sqlite3/lib/index.js"
const stats = new Map()
const norm = (s) => s.replace(/\s+/g, " ").trim()
const origPrepare = Database.prototype.prepare
Database.prototype.prepare = function (sql) {
  const stmt = origPrepare.call(this, sql)
  const key = norm(sql)
  const wrap = (name) => { const f = stmt[name]; if (typeof f !== "function") return; stmt[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a) } finally { const d = performance.now() - t; const e = stats.get(key) || { ms: 0, n: 0 }; e.ms += d; e.n++; stats.set(key, e) } } }
  for (const m of ["all", "get", "run", "iterate", "pluck", "raw", "expand"]) wrap(m)
  return stmt
}
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AI44ZEZI.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-DY32ILZH.js"),
])
const tool = process.argv[2], root = process.argv[3], args = JSON.parse(process.argv[4])
const pid = getProjectId(root)
const handlers = createToolHandlers()
await BrainDatabase.getRawInstance(pid, { readonly: true })
await handlers[tool](args, { projectPath: root, projectId: pid })
const rows = [...stats.entries()].map(([sql, e]) => ({ sql, ...e })).sort((a, b) => b.ms - a.ms)
let total = 0; for (const r of rows) total += r.ms
console.log("SQL total", total.toFixed(0), "ms across", rows.length, "statements")
for (const r of rows.slice(0, 15)) console.log(r.ms.toFixed(0).padStart(7), "ms", String(r.n).padStart(5), "x", r.sql.slice(0, 150))
