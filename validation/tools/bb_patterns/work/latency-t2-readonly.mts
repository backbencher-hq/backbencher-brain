// PATT-003: measure the T2 latency claim myself, read-only, and record what is TRUE.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const dbPath = "<corpus-root>/mcp/backbencher-brain/.bb-data/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
const projectId = "1d3d57103be91b8f9716d70199fe28a3f39245d9"
const runs = Number(process.argv[2] ?? 3)
// read-only proof, exactly like the campaign protocol
import { statSync } from "node:fs"
import { createHash } from "node:crypto"
const stat0 = statSync(dbPath)
const probe = new Database(dbPath, { readonly: true, fileMustExist: true })
const edgeHash = (db: any) => {
  const r = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(confidence),0) s FROM brain_relationship WHERE project_id=?").get(projectId)
  return createHash("sha256").update(`${r.c}:${Math.round(r.s*1000)}`).digest("hex").slice(0,16)
}
const h0 = edgeHash(probe)
const facts = probe.prepare(`SELECT (SELECT COUNT(*) FROM brain_file WHERE project_id=@p) f, (SELECT COUNT(*) FROM brain_symbol WHERE project_id=@p) s, (SELECT COUNT(*) FROM brain_relationship WHERE project_id=@p) r`).get({p:projectId}) as any
const load = (await import("node:fs")).readFileSync("/proc/loadavg","utf8").trim()
console.log(`T2 index: files=${facts.f} symbols=${facts.s} relationships=${facts.r} dbBytes=${stat0.size} load=${load}`)
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const out: any[] = []
for (let i = 0; i < runs + 1; i++) {
  const c0 = process.cpuUsage(); const t0 = performance.now()
  const res = await handler({} as any, { projectId } as any)
  const wall = performance.now() - t0; const c = process.cpuUsage(c0)
  const row = { run: i, phase: i === 0 ? "warmup" : "measured", wallMs: Math.round(wall), cpuMs: Math.round((c.user + c.system)/1000), isError: !!(res as any).isError, outBytes: JSON.stringify(res).length }
  console.log(JSON.stringify(row)); if (i > 0) out.push(row)
}
const hs = out.map(o=>o.wallMs).sort((a,b)=>a-b)
const cs = out.map(o=>o.cpuMs).sort((a,b)=>a-b)
const h1 = edgeHash(probe); const stat1 = statSync(dbPath)
const summary = { p50Ms: hs[Math.floor(hs.length/2)], p95Ms: hs[Math.max(0,Math.ceil(hs.length*0.95)-1)], cpuP50Ms: cs[Math.floor(cs.length/2)], budgetMs: 5000, withinBudget: hs[Math.max(0,Math.ceil(hs.length*0.95)-1)] <= 5000, readMovedDb: stat0.size !== stat1.size || stat0.mtimeMs !== stat1.mtimeMs, edgeHashBefore: h0, edgeHashAfter: h1 }
console.log(JSON.stringify(summary))
