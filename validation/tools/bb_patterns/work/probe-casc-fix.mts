process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database("<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/bbdata/projects/" + process.argv[2] + "/brain.db", { readonly: true })
const PROJ = process.argv[2]!
const syms = db.prepare(`SELECT s.id, s.name, s.symbol_type t FROM brain_symbol s WHERE s.project_id=?`).all(PROJ) as any[]
for (const s of syms) console.log(`${s.t.padEnd(10)} ${s.name}  ${s.id.split(":").slice(1).join(":")}`)
console.log("\n--- relationships ---")
const rel = db.prepare(`SELECT r.relationship_type rt, sr.name src, tr.name tgt, r.target_external ext FROM brain_relationship r
  LEFT JOIN brain_symbol sr ON sr.id=r.source_symbol_id LEFT JOIN brain_symbol tr ON tr.id=r.target_symbol_id
  WHERE r.project_id=?`).all(PROJ) as any[]
for (const r of rel) console.log(`${r.rt.padEnd(14)} ${String(r.src??"-").padEnd(12)} -> ${String(r.tgt??"(null)").padEnd(14)} ext=${r.ext??""}`)
