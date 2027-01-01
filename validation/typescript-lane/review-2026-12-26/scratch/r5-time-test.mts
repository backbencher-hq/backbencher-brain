import Database from "better-sqlite3"
import * as fs from "node:fs"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index.ts"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution.ts"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
for (const langs of [["javascript","jsx","typescript","tsx","python"], ["javascript","jsx","typescript","tsx","vue","python"]]) {
  fs.copyFileSync(".ts-store-r5c/base.db", ".ts-store-r5c/run.db")
  const db = new Database(".ts-store-r5c/run.db")
  const t0 = Date.now()
  const { index } = buildBindingIndex(db, PID)
  const t1 = Date.now()
  const out = resolveImportBoundTargets(db, PID, { index, languages: langs })
  const t2 = Date.now()
  console.log(langs.includes("vue") ? "WITH vue:" : "WITHOUT vue:", "buildBindingIndex", ((t1-t0)/1000).toFixed(1)+"s", "resolve", ((t2-t1)/1000).toFixed(1)+"s", JSON.stringify({attached: out.attached, corrected: out.corrected}))
  db.close()
}
