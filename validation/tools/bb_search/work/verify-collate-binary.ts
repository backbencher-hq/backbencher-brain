// Does `LIKE ? COLLATE BINARY` actually give case-sensitive matching, and does it
// still use the name index (no leading wildcard on the RHS)?
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const cnt = (sql: string, ...p: any[]) => (db.prepare(`SELECT COUNT(*) n FROM brain_symbol s WHERE s.project_id=? AND COALESCE(s.line_start,0)>0 AND s.name NOT LIKE '/%/%' AND ${sql}`).get(P, ...p) as any).n
const out: any = { pragma_case_sensitive_like: db.pragma("case_sensitive_like", { simple: true }) }
for (const q of ["arpspoofer", "ArpSpoofer", "newarpspoofer"]) {
  out[q] = {
    like_plain: cnt("s.name LIKE ? ESCAPE '\\'", "%" + q + "%"),
    like_binary: cnt("s.name LIKE ? COLLATE BINARY ESCAPE '\\'", "%" + q + "%"),
    like_prefix_binary: cnt("s.name LIKE ? COLLATE BINARY ESCAPE '\\'", q + "%"),
    byte_contains_expected: cnt("instr(s.name, ?) > 0", q),
  }
}
// Query-plan check: the prefix form must stay an index range scan, not a full scan.
const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT s.id FROM brain_symbol s WHERE s.project_id=? AND s.name LIKE ? COLLATE BINARY ESCAPE '\\'`).all(P, "Arp%") as any[]
out.query_plan_prefix = plan.map((r: any) => r.detail)
console.log(JSON.stringify(out, null, 2))
