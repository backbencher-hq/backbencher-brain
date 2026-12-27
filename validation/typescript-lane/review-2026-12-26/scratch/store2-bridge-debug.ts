import Database from "better-sqlite3"
import { join } from "node:path"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"
const dir = process.argv[2]!
const db = new Database(join(dir, "brain.db"))
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const res = deriveBridgeEdges(db as any, pid, false)
console.log("unavailable:", res.unavailable, "reasons:", JSON.stringify(res.unavailableReasons))
console.log("httpRouteStats:", res.httpRouteStats && { composed: res.httpRouteStats.composed, refused: res.httpRouteStats.refused, rr: [...res.httpRouteStats.refusedReasons] })
const q = db.prepare(`SELECT s.id, s.api_contract_path FROM brain_symbol s WHERE s.project_id = ? AND (s.api_contract_path IS NOT NULL OR s.source_text LIKE '%fetch(%')`).all(pid)
console.log("candidate rows:", q.length, q.map((r:any)=>r.api_contract_path))
const req = db.prepare(`SELECT s.id, s.source_text FROM brain_symbol s WHERE s.project_id = ? AND s.source_text LIKE '%requests.%'`).all(pid)
console.log("request rows:", req.length)
