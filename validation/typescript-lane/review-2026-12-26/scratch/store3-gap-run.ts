import Database from "better-sqlite3"
import { applyTypeScriptExternalReceiverDisposition } from "../../../../src/ast/typescript-external-receiver-disposition"
const db = new Database(process.argv[2]!)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const before = (db.prepare(`SELECT count(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE sf.language IN ('typescript','tsx') AND r.target_symbol_id IS NULL AND r.relationship_type IN ('calls','uses','instantiates','references') AND json_extract(r.metadata,'$.bindingPolicy') IS NULL AND json_extract(r.metadata,'$.isExternalTarget') IS NULL AND json_extract(r.metadata,'$.externalReason') IS NULL`).get() as any).c
console.log("before unmarked gaps:", before)
console.log("run1:", JSON.stringify(applyTypeScriptExternalReceiverDisposition(db, pid)))
console.log("run2:", JSON.stringify(applyTypeScriptExternalReceiverDisposition(db, pid)))
const after = (db.prepare(`SELECT count(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE sf.language IN ('typescript','tsx') AND r.target_symbol_id IS NULL AND r.relationship_type IN ('calls','uses','instantiates','references') AND json_extract(r.metadata,'$.bindingPolicy') IS NULL AND json_extract(r.metadata,'$.isExternalTarget') IS NULL AND json_extract(r.metadata,'$.externalReason') IS NULL`).get() as any).c
console.log("after unmarked gaps:", after)
console.log("sample:", JSON.stringify(db.prepare(`SELECT target_external, externalReason, bindingPolicy FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy')='declared-external' AND json_extract(metadata,'$.externalDisposition')='typescript-external-receiver-disposition' LIMIT 6`).all()))
