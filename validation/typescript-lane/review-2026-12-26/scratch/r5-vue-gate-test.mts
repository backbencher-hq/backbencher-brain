import Database from "better-sqlite3"
import * as fs from "node:fs"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index.ts"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution.ts"
import { applyP02BindingGates } from "../../../../src/ast/parallel-indexer.ts"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const BASE = ".ts-store-r5/vue-test/brain.db"
const RUN = ".ts-store-r5/vue-test/gate.db"
fs.copyFileSync(BASE, RUN)
const db = new Database(RUN)
db.pragma("journal_mode = WAL")
const count = () => db.prepare(`SELECT COUNT(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND lower(sf.language)='vue' AND r.target_symbol_id IS NOT NULL`).get(PID).c
console.log("vue rows bound before:", count())
const { index } = buildBindingIndex(db, PID)
const out = resolveImportBoundTargets(db, PID, { index, languages: ["javascript","jsx","typescript","tsx","python","vue"] })
console.log("resolve:", JSON.stringify({attached: out.attached, corrected: out.corrected}), "| vue bound:", count())
const raw: any = {
  prepare: (sql: string) => db.prepare(sql),
  run: (sql: string) => db.exec(sql),
  all: (sql: string) => db.prepare(sql).all(),
  get: (sql: string) => db.prepare(sql).get(),
  exec: (sql: string) => db.exec(sql),
}
const g = applyP02BindingGates(raw, PID)
console.log("gates:", JSON.stringify(g), "| vue bound after gates:", count())
for (const m of db.prepare(`SELECT COALESCE(json_extract(r.metadata,'$.bridgeMechanism'),'(none)') bm, COUNT(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND lower(sf.language)='vue' AND r.target_symbol_id IS NOT NULL GROUP BY bm ORDER BY c DESC LIMIT 6`).all(PID) as any[]) console.log("  ", JSON.stringify(m))
db.close()
