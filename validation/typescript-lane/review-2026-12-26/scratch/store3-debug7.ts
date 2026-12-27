import Database from "better-sqlite3"
import { applyTypeScriptPathAliasResolution } from "../../../../src/ast/typescript-path-alias-resolution"
const dbp = process.argv[2]!
const db = new Database(dbp)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
for (const r of db.prepare("SELECT id, relationship_type t, target_external te, target_symbol_id ts, metadata FROM brain_relationship WHERE relationship_type IN ('calls','imports','exports')").all() as any[]) console.log(r.t, r.te, r.ts ? String(r.ts).slice(-28) : null, r.t === "calls" ? JSON.stringify(JSON.parse(r.metadata).importedBinding) : "")
console.log("pass:", JSON.stringify(applyTypeScriptPathAliasResolution(db, pid)))
for (const r of db.prepare("SELECT relationship_type t, target_external te, target_symbol_id ts FROM brain_relationship WHERE relationship_type IN ('calls','imports')").all() as any[]) console.log(r.t, r.te, r.ts ? String(r.ts).slice(-28) : null)
