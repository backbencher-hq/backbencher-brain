import Database from "better-sqlite3"
import { applyTypeScriptExternalReceiverDisposition } from "../../../../src/ast/typescript-external-receiver-disposition"
import { typescriptLibMemberSets } from "../../../../src/ast/typescript-lib-external-declaration"

const db = new Database(process.argv[2]!)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const sets = typescriptLibMemberSets()
console.log("lib member sets:", sets ? `${sets.byName.size} names / ${sets.entries} interface-member entries` : "unavailable")
const count = (bp: string, extra = "") => (db.prepare(`SELECT count(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND sf.language IN ('typescript','tsx','mts','cts') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')=? ${extra}`).get(pid, bp) as any).c
console.log("before: withdrawn-unproven-receiver =", count("withdrawn-unproven-receiver"), "declared-external =", count("declared-external"))
console.log("run1:", JSON.stringify(applyTypeScriptExternalReceiverDisposition(db, pid)))
console.log("run2:", JSON.stringify(applyTypeScriptExternalReceiverDisposition(db, pid)))
console.log("after: withdrawn-unproven-receiver =", count("withdrawn-unproven-receiver"), "declared-external =", count("declared-external"))
const sample = db.prepare(`SELECT r.target_external leaf, json_extract(r.metadata,'$.calleeExpression') ce, substr(json_extract(r.metadata,'$.externalProof'),1,140) proof FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND json_extract(r.metadata,'$.externalReason')='lib-member-of-typed-receiver' LIMIT 8`).all(pid)
console.log("sample:", JSON.stringify(sample, null, 1))
db.close()
