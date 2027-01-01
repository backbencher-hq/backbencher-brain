import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution"
const db = new Database(process.argv[2]!)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
const rows = db.prepare(`SELECT r.id, r.relationship_type k, r.target_external te, r.metadata md, ss.file_id sfid FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id WHERE r.project_id=? AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.importedBinding.specifier')='@element-plus/constants'`).all(pid) as any[]
for (const r of rows) {
  const srcFile = index.filePath.get(r.sfid)
  console.log("row:", r.k, r.te, "srcFile:", srcFile, "in index:", !!index.filePath.get(r.sfid), "fileIdByPath has:", index.fileIdByPath.get(srcFile ?? ""))
}
const out = resolveImportBoundTargets(db, pid, { index, languages: ["javascript","jsx","typescript","tsx"] })
console.log("out:", JSON.stringify({ attached: out.attached, scanned: out.scanned, byReason: out.byReason, agreed: out.agreed }))
for (const r of rows) console.log("after row:", db.prepare("SELECT target_symbol_id FROM brain_relationship WHERE id=?").get(r.id))
db.close()
