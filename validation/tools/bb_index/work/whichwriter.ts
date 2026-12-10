// Name the WRITER that leaves a file-level row at 0: the row's metadata records which
// path bound it (bindingBasis / bindingPolicy), so the culprit is identifiable from data.
import { readdirSync } from "node:fs"
import Database from "better-sqlite3"
const dataDir = process.argv[2]!
const root = dataDir + "/projects"
const db = readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => root + "/" + x.name + "/brain.db")[0]
const d = new Database(db, { readonly: true })
try {
  const rows = d.prepare(`
    WITH j AS (
      SELECT r.id, r.relationship_type t, r.is_cross_file stored, r.source_symbol_id,
        COALESCE(
          (SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = r.source_symbol_id),
          (SELECT sbf.id FROM brain_file sbf WHERE sbf.project_id = r.project_id AND sbf.relative_path = r.source_external)
        ) srcFile,
        (SELECT ts.file_id FROM brain_symbol ts WHERE ts.id = r.target_symbol_id) tgtFile,
        json_extract(r.metadata,'$.bindingBasis') basis,
        json_extract(r.metadata,'$.bindingPolicy') pol,
        json_extract(r.metadata,'$.role') role
      FROM brain_relationship r
      WHERE r.target_symbol_id IS NOT NULL AND r.relationship_type <> 'contains' AND r.is_cross_file IS NOT NULL
    )
    SELECT t, basis, pol, role, COUNT(*) c FROM j
     WHERE srcFile IS NOT NULL AND tgtFile IS NOT NULL AND stored = 0 AND srcFile <> tgtFile
     GROUP BY t, basis, pol, role ORDER BY c DESC`)
    .all() as any[]
  console.log("wrong0 rows grouped by the path that bound them:")
  for (const r of rows) console.log(`  ${String(r.c).padStart(5)}  type=${String(r.t).padEnd(10)} basis=${String(r.basis ?? "-").padEnd(28)} policy=${String(r.pol ?? "-").padEnd(34)} role=${r.role ?? "-"}`)
} finally { d.close() }
