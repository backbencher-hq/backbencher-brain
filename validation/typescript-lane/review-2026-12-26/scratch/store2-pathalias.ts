import Database from "better-sqlite3"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { applyTypeScriptPathAliasResolution } from "../../../../src/ast/typescript-path-alias-resolution"

const dir = process.argv[2]!
const db = new Database(join(dir, "brain.db"))
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const show = () => db.prepare("SELECT relationship_type t, target_external te, COALESCE(substr(target_symbol_id,42),'-') ts, json_extract(metadata,'$.bindingBasis') bb, json_extract(metadata,'$.bindingPolicy') bp, json_extract(metadata,'$.isExternalTarget') ext FROM brain_relationship WHERE relationship_type IN ('calls','imports') ORDER BY relationship_type, target_external").all()
console.log("BEFORE:"); for (const r of show()) console.log(" ", JSON.stringify(r))
console.log("run:", JSON.stringify(await applyTypeScriptPathAliasResolution(db, pid)))
console.log("run2:", JSON.stringify(await applyTypeScriptPathAliasResolution(db, pid)))
console.log("AFTER:"); for (const r of show()) console.log(" ", JSON.stringify(r))
