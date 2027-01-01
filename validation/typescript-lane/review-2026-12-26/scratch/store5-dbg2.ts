import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { bindingCandidateFiles, resolveThroughStarSources } from "../../../../src/ast/binding-resolution"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
const fid = index.fileIdByPath.get("packages/components/calendar/src/use-date-table.ts")!
console.log("importsByFile for use-date-table:", JSON.stringify(index.importsByFile.get(fid)))
const cands = bindingCandidateFiles(index, fid, "@element-plus/constants")
console.log("candidates:", JSON.stringify(cands))
if (cands?.[0]) {
  console.log("consts stars:", JSON.stringify(index.starsByFile.get(cands[0])))
  console.log("WEEK_DAYS star chain:", JSON.stringify(resolveThroughStarSources(index, cands[0], "WEEK_DAYS")))
  console.log("surface:", JSON.stringify([...(index.exportsByFile.get(cands[0]) ?? [])]))
}
// the imports rows in the store for this file
for (const r of db.prepare(`SELECT target_external, metadata FROM brain_relationship WHERE relationship_type='imports' AND source_external='packages/components/calendar/src/use-date-table.ts' AND target_external='WEEK_DAYS'`).all() as any[]) console.log("import row:", r.target_external, String(r.metadata).slice(0, 260))
