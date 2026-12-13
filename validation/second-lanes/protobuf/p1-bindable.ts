// Protobuf: the imports rows carry a path specifier and a brain_import row, but no target. Is there a
// FILE-LEVEL symbol to bind, and does the specifier resolve to an indexed file?
import Database from "better-sqlite3"
import * as path from "node:path"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const rows = q(
  `SELECT r.id rid, r.target_external t, f.relative_path src
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
   JOIN brain_file f ON f.id=s.file_id
   WHERE f.language='protobuf' AND r.relationship_type='imports' AND r.target_symbol_id IS NULL`,
)
const indexed = new Set(q(`SELECT relative_path p FROM brain_file WHERE language='protobuf'`).map((r: any) => r.p))
console.log(`unbound protobuf imports: ${rows.length}`)
let resolveExact = 0
let resolveBySuffix = 0
let none = 0
for (const r of rows) {
  const t = String(r.t ?? "")
  if (indexed.has(t)) resolveExact++
  else if ([...indexed].some((p: string) => p.endsWith(t))) resolveBySuffix++
  else none++
}
console.log(`  resolves to an indexed .proto path EXACTLY : ${resolveExact}`)
console.log(`  resolves by PATH SUFFIX                  : ${resolveBySuffix}`)
console.log(`  resolves to nothing                      : ${none}`)

console.log(`\nmodule symbols per protobuf file:`)
console.log(
  JSON.stringify(
    q(`SELECT COUNT(DISTINCT s.file_id) files, COUNT(*) modules FROM brain_symbol s
       JOIN brain_file f ON f.id=s.file_id WHERE f.language='protobuf' AND s.symbol_type='module'`)[0],
  ),
)
