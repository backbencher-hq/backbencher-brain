// Apply the S2-13 external declaration to a real store, and print the contract before and after.
//
//   npx tsx validation/second-lanes/solidity/p4-apply-external.ts <brain.db> <projectId>
//
// NOTE ON WIRING: the production call site belongs in `src/ast/parallel-indexer.ts`, which this
// workstream may not edit without owner approval (it is a shared file). Until that is approved this
// script is the executor, and it calls the SAME exported function the indexer would.
import Database from "better-sqlite3"
import { applySoliditySourcePathClaims } from "../../../src/ast/solidity-external-declaration"

const db = new Database(process.argv[2]!)
const projectId = process.argv[3]!

const bucket = () =>
  db
    .prepare(
      `SELECT
        COUNT(*) AS edges,
        SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
        SUM(CASE WHEN target_symbol_id IS NULL AND (
              COALESCE(json_extract(metadata,'$.isExternalTarget'),0) = 1
              OR json_extract(metadata,'$.bindingPolicy') = 'declared-external'
            ) THEN 1 ELSE 0 END) AS external
       FROM brain_relationship r
       WHERE project_id = ?
         AND EXISTS (SELECT 1 FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
                      WHERE s.id = r.source_symbol_id AND f.language = 'solidity')`,
    )
    .get(projectId) as any

console.log("BEFORE:", JSON.stringify(bucket()))
const out = applySoliditySourcePathClaims(db, projectId)
console.log("pass  :", JSON.stringify(out))
console.log("AFTER :", JSON.stringify(bucket()))
db.close()
process.exit(out.promoted >= 0 ? 0 : 1)
