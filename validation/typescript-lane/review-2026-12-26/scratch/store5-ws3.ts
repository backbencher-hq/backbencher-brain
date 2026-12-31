import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveImportBoundTargets, bindingCandidateFiles } from "../../../../src/ast/binding-resolution"
const db = new Database(process.argv[2]!)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const cnt = () => (db.prepare(`SELECT count(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND sf.language IN ('typescript','tsx') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.importedBinding.specifier') LIKE '@element-plus/%'`).get(pid) as any).c
console.log("before unresolved workspace rows:", cnt())
const { index } = buildBindingIndex(db, pid)
const sidx = index.fileIdByPath.get("scripts/update-version.ts")!
console.log("candidates build-utils:", JSON.stringify(bindingCandidateFiles(index, sidx, "@element-plus/build-utils")))
const out = resolveImportBoundTargets(db, pid, { index, languages: ["javascript","jsx","typescript","tsx"] })
console.log("pass:", JSON.stringify({ attached: out.attached, corrected: out.corrected }))
console.log("after unresolved workspace rows:", cnt())
const bound = db.prepare(`SELECT json_extract(r.metadata,'$.importedBinding.specifier') spec, json_extract(r.metadata,'$.importedBinding.binding') bnd, count(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND json_extract(r.metadata,'$.importedBinding.specifier') LIKE '@element-plus/build-%' AND r.target_symbol_id IS NOT NULL GROUP BY 1,2`).all(pid)
console.log("bound build-*:", JSON.stringify(bound))
db.close()
