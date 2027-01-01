import Database from "better-sqlite3"
import { loadWorkspacePackages } from "../../../../src/ast/workspace-packages.ts"
const db = new Database("/tmp/r5-final-test.db", { readonly: true })
const pid = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const rootRow = db.prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? AND path IS NOT NULL LIMIT 1`).get(pid) as any
const abs = String(rootRow?.path ?? ""), rel = String(rootRow?.relative_path ?? "")
const root = abs.slice(0, abs.length - rel.length).replace(/\/+$/, "")
console.log("root:", root, "| pkgs:", loadWorkspacePackages(root).length)
const g = db.prepare(`SELECT r.id, r.target_external leaf, sf.relative_path src FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND lower(sf.language) IN ('typescript','tsx') AND r.target_symbol_id IS NULL AND r.target_external='isArray' AND json_extract(r.metadata,'$.bindingPolicy') IS NULL LIMIT 3`).all(pid) as any[]
for (const x of g) {
  const imps = db.prepare(`SELECT target_external t, json_extract(metadata,'$.module') m, json_extract(metadata,'$.declaredName') d FROM brain_relationship WHERE project_id=? AND relationship_type='imports' AND source_external=?`).all(pid, x.src) as any[]
  console.log("gap", x.src, "-> imports:", imps.map(i => `${i.d}@${i.m}`).join(", "))
}
db.close()
