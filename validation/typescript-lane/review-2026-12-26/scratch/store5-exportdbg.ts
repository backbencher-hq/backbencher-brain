import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveThroughReexports, resolveThroughStarSources } from "../../../../src/ast/binding-resolution"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
// imports rows of locale index for af
for (const r of db.prepare(`SELECT id, target_external, metadata FROM brain_relationship WHERE relationship_type='imports' AND source_external='packages/locale/index.ts' AND target_external LIKE '%af%' LIMIT 3`).all() as any[]) {
  console.log("import row:", r.id.slice(-70), r.target_external, String(r.metadata).slice(0, 240))
}
const fid = index.fileIdByPath.get("packages/locale/index.ts")!
console.log("reexportsByFile has fid:", !!index.reexportsByFile.get(fid), "keys:", JSON.stringify([...(index.reexportsByFile.get(fid)?.keys() ?? [])].slice(0, 8)))
console.log("af chain:", JSON.stringify(resolveThroughReexports(index, fid, "af")))
console.log("af star:", JSON.stringify(resolveThroughStarSources(index, fid, "af")))
console.log("surface:", JSON.stringify([...(index.exportsByFile.get(fid) ?? [])].slice(0, 8)))
const afTarget = index.fileIdByPath.get("packages/locale/lang/af.ts")
console.log("af.ts:", !!afTarget, "defaults:", JSON.stringify(afTarget ? index.defaultExportSymbols?.get(afTarget) : null), "names:", JSON.stringify(afTarget ? index.defaultExportNames?.get(afTarget) : null))
db.close()
