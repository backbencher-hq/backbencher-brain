// TS-C5-005 probe: rows with bridge_mechanism set while is_cross_language=0.
import Database from "better-sqlite3"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const db = new Database(`.ts-store-r5/projects/${PID}/brain.db`, { readonly: true })
const rows = db.prepare(`select r.id, r.relationship_type rt, r.bridge_mechanism bm, r.is_cross_language ic, r.source_symbol_id ss, r.target_symbol_id ts, json_extract(r.metadata,'$.bindingPolicy') bp, json_extract(r.metadata,'$.fileLevel') fl from brain_relationship r where r.bridge_mechanism is not null and r.is_cross_language=0`).all() as any[]
console.log("flag0+mechanism rows:", rows.length)
console.log(JSON.stringify(rows.slice(0, 6)))
// Now test: run applyP02BindingGates on the store? (read-only here) — instead inspect the code path:
// these are rows the P02 gate refused (bindingPolicy refused-non-code-target-language) AFTER evidence
// set import-path. Which gate statement sets is_cross_language=0 without clearing bridge_mechanism?
