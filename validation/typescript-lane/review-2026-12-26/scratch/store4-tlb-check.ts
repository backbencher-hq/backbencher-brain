// TS-R-056 check: are any terminal-local-binding rows actually a local const bound to an
// imported value (bindable through local const tracking), or all genuine local functions?
import Database from "better-sqlite3"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id

const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS srcPath
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL
     AND json_extract(r.metadata,'$.bindingPolicy') = 'terminal-local-binding'
`).all(pid) as any[]

// local names imported per file
const imports = new Map<string, Set<string>>()
for (const r of db.prepare(`SELECT source_external src, metadata md FROM brain_relationship WHERE project_id=? AND relationship_type='imports'`).all(pid) as any[]) {
  const src = r.src; if (!src) continue
  if (!imports.has(src)) imports.set(src, new Set())
  let md: any = {}; try { md = JSON.parse(r.md ?? "{}") } catch {}
  for (const k of [md.alias, md.declaredName, md.importedBindings].flat()) if (typeof k === "string" && k) imports.get(src)!.add(k)
}
let importedName = 0, matchedImport = 0
const samples: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const leaf = String(r.leaf ?? "").split(":").pop()!
  if (imports.get(r.srcPath)?.has(leaf)) {
    importedName++
    if (samples.length < 10) samples.push(`${leaf} @ ${r.srcPath}`)
  }
}
console.log("terminal-local-binding rows:", rows.length, "whose leaf is ALSO imported by the same file:", importedName)
console.log(JSON.stringify(samples))
