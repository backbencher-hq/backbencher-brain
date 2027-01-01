// owner-without-provable-member: owner provenance.
//  (a) owner name is a TypeScript lib interface (HTMLElement, Node, Event, KeyboardEvent, ...)
//      and the target leaf is a member of that interface -> lib member, declared external.
//  (b) owner name is imported by the row's own file from an external package (Dayjs, TinyColor,
//      ...) -> external owner.
//  (c) owner name is a project symbol name -> could be bound by member-owner-resolution if the
//      member exists; report what member resolution finds.
import Database from "better-sqlite3"
import { typescriptLibMemberSets } from "../../../../src/ast/typescript-lib-external-declaration"
import { typescriptLibVocabulary } from "../../../../src/ast/typescript-lib-external-declaration"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external leaf, r.metadata md, sf.relative_path f, ss.source_text body
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='withdrawn-owner-without-provable-member'
`).all(pid) as any[]

const vocab = typescriptLibVocabulary()
const sets = typescriptLibMemberSets()
const extImports = new Map<string, Set<string>>()
for (const r of db.prepare(`SELECT source_external src, target_external tgt FROM brain_relationship WHERE project_id=? AND relationship_type='imports' AND json_extract(metadata,'$.isExternalTarget')=1`).all(pid) as any[]) {
  if (!r.src) continue
  if (!extImports.has(r.src)) extImports.set(r.src, new Set())
  extImports.get(r.src)!.add(String(r.tgt).split(":").pop())
}
let libOwner = 0, extOwner = 0, projectOwner = 0, other = 0
const libSamples: string[] = [], extSamples: string[] = [], projSamples: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const owner = String(md.owner ?? "")
  const leaf = String(r.leaf ?? "")
  const ext = extImports.get(r.f)
  if (ext?.has(owner)) {
    extOwner++
    if (extSamples.length < 10) extSamples.push(`${owner}.${leaf} @ ${r.f}`)
    continue
  }
  // lib interface owner: the owner name is a lib type and leaf is one of ITS members
  if (vocab?.names.has(owner)) {
    libOwner++
    if (libSamples.length < 14) libSamples.push(`${owner}.${leaf} @ ${r.f}`)
    continue
  }
  projectOwner++
  if (projSamples.length < 20) projSamples.push(`${owner}.${leaf} (${md.ownerEvidence ?? "?"}) @ ${r.f}`)
}
console.log("rows:", rows.length, "external-import owner:", extOwner, "lib-vocab owner:", libOwner, "project/other owner:", projectOwner)
console.log("lib:", JSON.stringify(libSamples, null, 1))
console.log("ext:", JSON.stringify(extSamples, null, 1))
console.log("proj:", JSON.stringify(projSamples, null, 1))
db.close()
