import Database from "better-sqlite3"
import { applyTypeScriptExternalReceiverDisposition } from "../../../../src/ast/typescript-external-receiver-disposition"

const db = new Database(process.argv[2]!)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const count = (bp: string) => (db.prepare(`SELECT count(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND sf.language IN ('typescript','tsx','mts','cts') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')=?`).get(pid, bp) as any).c
console.log("before: withdrawn-unproven-receiver =", count("withdrawn-unproven-receiver"), "| withdrawn-owner-without-provable-member =", count("withdrawn-owner-without-provable-member"))
console.log("run1:", JSON.stringify(applyTypeScriptExternalReceiverDisposition(db, pid)))
console.log("run2:", JSON.stringify(applyTypeScriptExternalReceiverDisposition(db, pid)))
console.log("after: withdrawn-unproven-receiver =", count("withdrawn-unproven-receiver"), "| withdrawn-owner-without-provable-member =", count("withdrawn-owner-without-provable-member"))
const samples = db.prepare(`SELECT r.target_external leaf, json_extract(r.metadata,'$.calleeExpression') ce, substr(json_extract(r.metadata,'$.externalProof'),1,130) proof FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND json_extract(r.metadata,'$.externalReason')='lib-member-of-typed-receiver' AND json_extract(r.metadata,'$.externalProof') LIKE '%local annotated%' LIMIT 10`).all(pid)
console.log("sample:", JSON.stringify(samples, null, 1))
db.close()
