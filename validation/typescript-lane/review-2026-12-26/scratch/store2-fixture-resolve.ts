import Database from "better-sqlite3"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution"

const dir = process.argv[2]!
const dbPath = join(dir, "brain.db")
const db = new Database(dbPath)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const before = db.prepare("SELECT id, relationship_type t, target_external te, target_symbol_id ts, json_extract(metadata,'$.bindingPolicy') bp FROM brain_relationship WHERE relationship_type IN ('calls','imports')").all()
const { index, stats } = buildBindingIndex(db, pid)
console.log("stats:", JSON.stringify(stats), "importsByFile:", JSON.stringify([...(index.importsByFile ?? [])].map(([k,v]:any)=>[k, v.map((x:any)=>`${x.local}:${x.kind}<-${x.module}`)])))
const out = resolveImportBoundTargets(db as any, pid, { index, languages: ["typescript","tsx"] })
console.log("out:", JSON.stringify(out))
const after = db.prepare("SELECT id, relationship_type t, target_external te, target_symbol_id ts, json_extract(metadata,'$.bindingPolicy') bp FROM brain_relationship WHERE relationship_type IN ('calls','imports')").all()
console.log("diff:", JSON.stringify(after.filter((r:any,i:number)=>JSON.stringify(r)!==JSON.stringify(before[i]))))
