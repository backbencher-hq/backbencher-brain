import Database from "better-sqlite3"
import { applyTypeScriptExternalReceiverDisposition } from "../../../../src/ast/typescript-external-receiver-disposition"
import { typescriptLibInterfaceMembers } from "../../../../src/ast/typescript-lib-external-declaration"

const db = new Database(process.argv[2]!)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const mem = typescriptLibInterfaceMembers("HTMLElement")
console.log("HTMLElement members:", mem?.size, "has contains:", mem?.has("contains"), "appendChild:", mem?.has("appendChild"))
console.log("Node members:", typescriptLibInterfaceMembers("Node")?.size, "| WeakMap:", typescriptLibInterfaceMembers("WeakMap")?.size)
const count = (bp: string) => (db.prepare(`SELECT count(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND sf.language IN ('typescript','tsx','mts','cts') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')=?`).get(pid, bp) as any).c
console.log("before: owner-without-provable-member =", count("withdrawn-owner-without-provable-member"), "| withdrawn-unproven-receiver =", count("withdrawn-unproven-receiver"), "| declared-external =", count("declared-external"))
console.log("run1:", JSON.stringify(applyTypeScriptExternalReceiverDisposition(db, pid)))
console.log("run2:", JSON.stringify(applyTypeScriptExternalReceiverDisposition(db, pid)))
console.log("after: owner-without-provable-member =", count("withdrawn-owner-without-provable-member"), "| withdrawn-unproven-receiver =", count("withdrawn-unproven-receiver"), "| declared-external =", count("declared-external"))
const samples = db.prepare(`SELECT r.target_external leaf, json_extract(r.metadata,'$.owner') owner, json_extract(r.metadata,'$.externalReason') er, substr(json_extract(r.metadata,'$.externalProof'),1,110) proof FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND json_extract(r.metadata,'$.externalReason') IN ('owner-is-lib-interface','owner-imported-from-external') LIMIT 10`).all(pid)
console.log("sample:", JSON.stringify(samples, null, 1))
db.close()
