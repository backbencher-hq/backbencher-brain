import Database from "better-sqlite3"
import * as fs from "node:fs"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index.ts"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution.ts"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const src = new Database("/tmp/r5-vue-test/brain.db")
const { index } = buildBindingIndex(src, PID)
const before = new Map<string, any>()
for (const r of src.prepare(`SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id ts FROM brain_relationship r WHERE r.project_id=? AND lower(r.relationship_type) IS NOT NULL AND r.target_symbol_id IS NULL`).all(PID) as any[]) before.set(r.id, r)
src.close()
fs.copyFileSync("/tmp/r5-vue-test/brain.db", "/tmp/r5-vue-test/run.db")
const db = new Database("/tmp/r5-vue-test/run.db")
resolveImportBoundTargets(db, PID, { index, languages: ["javascript","jsx","typescript","tsx","python","vue"] })
const q = db.prepare(`SELECT r.relationship_type t, r.target_external te, r.target_symbol_id ts, ts.name tn, sf2.relative_path tfile, sf.relative_path sfile, json_extract(r.metadata,'$.bindingBasis') basis, json_extract(r.metadata,'$.bindingPolicy') pol FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file sf2 ON sf2.id=ts.file_id WHERE r.project_id=? AND lower(sf.language)='vue' AND r.target_symbol_id IS NOT NULL AND json_extract(r.metadata,'$.bindingBasis') IS NOT NULL LIMIT 15`).all(PID)
console.log("sample vue rows now attached:")
for (const r of q) console.log("  ", JSON.stringify(r))
