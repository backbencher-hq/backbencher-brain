import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index.ts"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution.ts"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const countVue = (db: any) => db.prepare(`SELECT COUNT(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND lower(sf.language)='vue' AND r.target_symbol_id IS NULL`).get(PID).c
const src = new Database("/tmp/r5-vue-test/brain.db")
console.log("vue-source unresolved before:", countVue(src), "| all unresolved:", src.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NULL`).get(PID).c)
const { index } = buildBindingIndex(src, PID)
src.close()
for (const langs of [["javascript","jsx","typescript","tsx","python"], ["javascript","jsx","typescript","tsx","python","vue"]]) {
  const fs = await import("node:fs")
  fs.copyFileSync("/tmp/r5-vue-test/brain.db", "/tmp/r5-vue-test/run.db")
  const db = new Database("/tmp/r5-vue-test/run.db")
  const out = resolveImportBoundTargets(db, PID, { index, languages: langs })
  console.log(langs.includes("vue") ? "WITH vue:" : "baseline:", JSON.stringify(out), "| vue unresolved now:", countVue(db))
  db.close()
}
