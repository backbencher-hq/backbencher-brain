// Classify the workspace-specifier declared-external-import rows that remain after the
// src/ probe fix: is the imported name declared by the project (decidable to bind) or only
// re-exported from an external package (honest external, but the claim's PROOF is wrong)?
import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { bindingCandidateFiles, resolveThroughReexports, resolveThroughStarSources } from "../../../../src/ast/binding-resolution"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, ss.file_id AS srcFile
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL
     AND json_extract(r.metadata,'$.bindingPolicy') = 'declared-external-import'
     AND json_extract(r.metadata,'$.importedBinding.specifier') LIKE '@element-plus/%'
`).all(pid) as any[]

let declaredInProject = 0, memberUnresolved = 0, memberResolvedNoSym = 0, unknown = 0
const samples: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const spec = String(md.importedBinding?.specifier ?? "")
  const binding = String(md.importedBinding?.binding ?? r.leaf ?? "")
  const files = bindingCandidateFiles(index, r.srcFile, spec)
  if (!files || files.length === 0) { memberUnresolved++; continue }
  if (files.length > 1) { unknown++; continue }
  const target = files[0]!
  const local = index.symbolsByFile.get(target)?.get(binding) ?? []
  const chain = resolveThroughReexports(index, target, binding)
  const star = resolveThroughStarSources(index, target, binding)
  const total = local.length + chain.length + star.length
  if (total === 1) {
    declaredInProject++
    if (samples.length < 10) samples.push(`${binding} -> ${target.split(":").slice(-1)[0]} (local ${local.length}/chain ${chain.length}/star ${star.length})`)
  } else if (total === 0) memberResolvedNoSym++
  else unknown++
}
console.log("workspace declared-external rows:", rows.length)
console.log("  member resolves and name is a project symbol (1):", declaredInProject)
console.log("  member resolves, name is NO project symbol:", memberResolvedNoSym)
console.log("  member not resolvable:", memberUnresolved, " ambiguous/other:", unknown)
console.log(JSON.stringify(samples, null, 1))
db.close()
