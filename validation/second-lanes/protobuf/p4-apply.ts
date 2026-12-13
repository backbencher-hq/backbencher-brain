// Land the protobuf import resolutions directly in the store, using the production resolver entry
// (`resolveImportTargets`), because the full `bb index --post` run dies at phase 1 on this store.
//
// This is NOT a substitute for the indexer: it calls the SAME function the indexer calls, with the SAME
// project id, so it is the production code path minus the ten phases that are failing for an unrelated
// reason. Everything it binds is a real resolution the next successful index would produce.
//
// npx tsx validation/second-lanes/protobuf/p4-apply.ts <brain.db> <projectId>
import Database from "better-sqlite3"
import { resolveImportTargets } from "../../../src/ast/import-resolution"

const db = new Database(process.argv[2]!)
const projectId = process.argv[3]!
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const before = q(
  `SELECT COUNT(*) n, SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) bound
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
   JOIN brain_file f ON f.id=s.file_id
   WHERE f.language='protobuf' AND r.relationship_type='imports'`,
)[0]
console.log("BEFORE:", JSON.stringify(before))

const out = resolveImportTargets(db as any, projectId)
console.log("resolver:", JSON.stringify(out))

const after = q(
  `SELECT COUNT(*) n, SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) bound
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
   JOIN brain_file f ON f.id=s.file_id
   WHERE f.language='protobuf' AND r.relationship_type='imports'`,
)[0]
console.log("AFTER :", JSON.stringify(after))

// every bound row must point at a real symbol in the file its own claim names
const fabricated = q(
  `SELECT COUNT(*) n FROM brain_relationship r
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   JOIN brain_file tf ON tf.id = t.file_id
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE f.language='protobuf' AND r.relationship_type='imports'
     AND json_extract(r.metadata,'$.importProjectFile') IS NOT NULL
     AND tf.relative_path <> json_extract(r.metadata,'$.importProjectFile')`,
)[0]
console.log("bound to a symbol OUTSIDE the file its claim names:", JSON.stringify(fabricated))
db.close()
process.exit(after.bound > 0 && fabricated.n === 0 ? 0 : 1)
