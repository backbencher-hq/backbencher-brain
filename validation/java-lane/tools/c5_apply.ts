/**
 * Apply the C5 guard to a STORE COPY (never the live store) and report what it did.
 * Usage: npx tsx validation/java-lane/tools/c5_apply.ts <db-path>
 */
import Database from "better-sqlite3"
import { applyJavaStaticCrossFileReceiverRebind } from "../../../src/ast/java-static-cross-file-receiver"

const path = process.argv[2]
if (!path) {
  console.error("usage: c5_apply.ts <db-path>")
  process.exit(2)
}
const db = new Database(path)
db.pragma("journal_mode = WAL")
const pid = (db.prepare("select distinct project_id as p from brain_file where language='java'").get() as any).p
const before = db.prepare("select count(*) as n from brain_relationship where project_id=? and relationship_type='calls' and target_symbol_id is not null").get(pid) as any
const t0 = Date.now()
const r = applyJavaStaticCrossFileReceiverRebind(db, pid)
const ms = Date.now() - t0
const after = db.prepare("select count(*) as n from brain_relationship where project_id=? and relationship_type='calls' and target_symbol_id is not null").get(pid) as any
console.log(JSON.stringify({ projectId: pid, ms, resolvedBefore: before.n, resolvedAfter: after.n, ...r }, null, 1))
db.close()
