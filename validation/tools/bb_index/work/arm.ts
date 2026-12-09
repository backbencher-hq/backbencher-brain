// Which ARM binds the degraded rows? Instrument by temporarily replicating the arms'
// WHERE conditions as SELECTs against the post-incremental store, so the answer comes
// from the data rather than from reading the call graph.
import { readdirSync, utimesSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/conv"
const DATA = LANE + "/bbdata-stage"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
const d = new Database(dbPath(), { readonly: true })
try {
  const rows = d.prepare(`
    SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id,
           (SELECT COUNT(*) FROM brain_symbol s WHERE s.name = r.target_external) AS globalNameCount,
           (SELECT COUNT(*) FROM brain_symbol s WHERE s.name = r.target_external AND s.file_id = (SELECT file_id FROM brain_symbol x WHERE x.id = r.source_symbol_id)) AS sameFileNameCount,
           (SELECT COUNT(*) FROM brain_symbol s WHERE s.qualified_name = r.target_external) AS qnameCount,
           json_extract(r.metadata,'$.bindingBasis') basis
      FROM brain_relationship r ORDER BY t, te`).all() as any[]
  console.log("post-incremental store:")
  for (const r of rows) {
    console.log(`  ${String(r.t).padEnd(11)} ${String(r.te).padEnd(12)} bound=${r.target_symbol_id?"Y":"N"} basis=${String(r.basis ?? "MISSING").padEnd(26)} sameFileName=${r.sameFileNameCount} globalName=${r.globalNameCount} qname=${r.qnameCount}`)
  }
  console.log("\nINTERPRETATION: a degraded row that is BOUND means an arm other than r0ownName")
  console.log("executed on it (r0ownName is the ONLY arm here that stamps r2-bare-name-same-file).")
} finally { d.close() }
