// PROVE the mechanism rather than infer it: for a FILE-LEVEL row, source_symbol_id is
// NULL, so the COALESCE fallback '' makes `_res_name.file_id != ''` TRUE and the arm
// writes is_cross_file=1 unconditionally — regardless of where the target lives.
import { readdirSync } from "node:fs"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const root = REPO + "/validation/tools/bb_index/bbdata-cross/projects"
const db = readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => root + "/" + x.name + "/brain.db")[0]
const d = new Database(db, { readonly: true })
try {
  const rows = d.prepare(`SELECT r.relationship_type t, r.target_external te, r.source_symbol_id sid, r.source_external se, r.is_cross_file cf,
      (SELECT file_id FROM brain_symbol WHERE id = r.source_symbol_id) srcFileId,
      (SELECT file_id FROM brain_symbol WHERE id = r.target_symbol_id) tgtFileId
    FROM brain_relationship r ORDER BY t, te`).all() as any[]
  for (const r of rows) {
    const coalesced = r.srcFileId ?? ""
    const predicts = r.tgtFileId !== coalesced ? 1 : 0
    console.log(`  ${String(r.t).padEnd(10)} ${String(r.te).padEnd(11)} source_symbol_id=${r.sid === null ? "NULL" : "set"} stored_is_cross_file=${r.cf}  COALESCE(srcFileId,'')="${String(coalesced).slice(-14)}" predicts=${predicts}  ${predicts === r.cf ? "MATCHES" : "differs"}`)
  }
  console.log("\nA file-level row (source_symbol_id NULL) can therefore never store 0 from this arm:")
  console.log("  its srcFileId is NULL -> COALESCE gives '' -> tgtFileId != '' is always TRUE -> 1.")
} finally { d.close() }
