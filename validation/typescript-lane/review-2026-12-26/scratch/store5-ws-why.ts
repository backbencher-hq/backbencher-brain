// Why do the remaining workspace rows stay external? Print, per row, the specifier, the
// member, whether the workspace member holds that name, and whether the workspace entry
// re-exports it from an EXTERNAL package (so the honest reason is a barrel-to-external).
import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { bindingCandidateFiles } from "../../../../src/ast/binding-resolution"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
console.log("workspace keys:", JSON.stringify([...(index.workspacePackages ?? [])].map(([k]) => k)))
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, ss.file_id AS srcFile
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'declared-external-import'
     AND json_extract(r.metadata,'$.importedBinding.specifier') LIKE '@element-plus/%'
`).all(pid) as any[]
const bySpec: Record<string, number> = {}
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const spec = String(md.importedBinding?.specifier ?? "")
  bySpec[spec] = (bySpec[spec] ?? 0) + 1
}
console.log("by specifier:", JSON.stringify(bySpec))
// For @element-plus/utils: what does the utils entry re-export the name from?
for (const name of ["isArray", "isFunction", "isString", "isObject", "hasOwn", "ensureArray", "hyphenate"]) {
  const re = db.prepare(`SELECT target_external, metadata FROM brain_relationship WHERE relationship_type='imports' AND source_external LIKE 'packages/utils/%' AND (target_external LIKE ? OR json_extract(metadata,'$.declaredName') = ?) AND json_extract(metadata,'$.isReExport') = 1 LIMIT 2`).all(`%:${name}`, name) as any[]
  console.log(name, "clauses:", JSON.stringify(re.map((x: any) => ({ t: x.target_external, m: String(x.metadata).slice(0, 130) }))))
}
db.close()
