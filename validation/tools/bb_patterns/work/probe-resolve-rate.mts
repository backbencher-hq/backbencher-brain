// PATT-016: what per-language call-resolution rate can the engine measure cheaply?
// "Resolved" = an incoming usage edge with a target_symbol_id; the denominator is the
// usage rows that NAME a symbol. That is the ratio a reader needs to discount a page.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = process.argv[2]!
const db = new Database(process.argv[3] ?? `${process.env.BB_DATA_DIR}/projects/${P}/brain.db`, { readonly: true })
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
const rows = db.prepare(`
  SELECT f.language lang,
         COUNT(*) total,
         SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) resolved
  FROM brain_relationship r
  LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
  LEFT JOIN brain_file f ON f.id = s.file_id
  WHERE r.project_id=? AND r.relationship_type IN (${types})
  GROUP BY f.language ORDER BY total DESC`).all(P, ...USAGE) as any[]
console.log("lang        total  resolved   rate")
for (const r of rows) {
  const rate = r.total ? (r.resolved / r.total * 100).toFixed(1) : "0.0"
  console.log(`${String(r.lang??"?") .padEnd(11)} ${String(r.total).padStart(6)} ${String(r.resolved).padStart(9)}  ${rate.padStart(5)}%`)
}
