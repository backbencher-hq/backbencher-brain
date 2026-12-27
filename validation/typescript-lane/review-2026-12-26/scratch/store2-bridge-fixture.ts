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
const res = deriveBridgeEdges(db, pid, false)
console.log("unavailable:", res.unavailable ?? "none")
console.log("counts:", JSON.stringify(res.counts), "examined:", JSON.stringify(res.examined))
console.log("http stats:", res.httpRouteStats && { composed: res.httpRouteStats.composed, refused: res.httpRouteStats.refused, reasons: [...res.httpRouteStats.refusedReasons] })
console.log("rows:", db.prepare("SELECT bridge_mechanism m, target_external te, json_extract(metadata,'$.bridgeEvidence.routePath') rp, json_extract(metadata,'$.bridgeEvidence.requestPath') req FROM brain_relationship WHERE bridge_mechanism IS NOT NULL").all())
