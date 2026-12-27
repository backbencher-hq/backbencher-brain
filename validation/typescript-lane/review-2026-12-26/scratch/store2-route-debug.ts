import Database from "better-sqlite3"
import { join } from "node:path"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"
const dir = process.argv[2]!
const raw = new Database(join(dir, "brain.db"))
const db: any = Object.assign(raw, {
  run: (sql: string, ...params: any[]) => {
    const stmt = raw.prepare(sql)
    const info = params.length > 0 ? (stmt as any).run(...params) : (stmt as any).run()
    return { changes: Number(info?.changes ?? 0) }
  },
})
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
for (const r of db.prepare("SELECT name, substr(source_text,1,120) t FROM brain_symbol WHERE file_id LIKE '%client.ts'").all()) console.log("SYM", r.name, JSON.stringify(r.t))
const res = deriveBridgeEdges(db, pid, false)
console.log("counts:", JSON.stringify(res.counts), "stats:", res.httpRouteStats && { composed: res.httpRouteStats.composed, refused: res.httpRouteStats.refused, reasons: [...res.httpRouteStats.refusedReasons] })
console.log(db.prepare("SELECT json_extract(metadata,'$.bridgeEvidence.requestPath') req, source_symbol_id, count(*) c FROM brain_relationship WHERE bridge_mechanism='http-contract' GROUP BY 1,2").all().map((r:any)=>`${r.req} ${String(r.source_symbol_id).split(':').slice(-3).join(':')} x${r.c}`))
