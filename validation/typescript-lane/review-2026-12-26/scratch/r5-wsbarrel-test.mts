import Database from "better-sqlite3"
import { applyTypeScriptExternalReceiverDisposition } from "../../../../src/ast/typescript-external-receiver-disposition.ts"
const db = new Database("/tmp/r5-final-test.db")
const pid = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const count = () => db.prepare(`SELECT COUNT(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND lower(sf.language) IN ('typescript','tsx') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') IS NULL AND json_extract(r.metadata,'$.isExternalTarget') IS NULL AND json_extract(r.metadata,'$.externalReason') IS NULL`).get(pid).c
console.log("unmarked gaps before:", count())
const out = applyTypeScriptExternalReceiverDisposition(db as any, pid)
console.log("disposition:", JSON.stringify(out))
console.log("unmarked gaps after:", count())
const again = applyTypeScriptExternalReceiverDisposition(db as any, pid)
console.log("second run:", JSON.stringify({declared: again.declared, barrel: again.barrelExternal}))
db.close()
