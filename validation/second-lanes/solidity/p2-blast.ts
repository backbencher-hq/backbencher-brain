// BLAST RADIUS for a proposed resolver change: which languages write metadata.importProjectFile?
// If only non-top-15 lanes do, a branch keyed on it cannot affect the other agent's work.
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const rows = q(`SELECT r.relationship_type kind, r.target_external tgt, r.metadata md, f.relative_path p
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE json_extract(r.metadata,'$.importProjectFile') IS NOT NULL`)

const byLang = new Map<string, number>()
let withColon = 0
for (const r of rows) {
  const lang = detectLanguageFromPath(r.p) ?? "<unrouted>"
  byLang.set(lang, (byLang.get(lang) ?? 0) + 1)
  if (String(r.tgt ?? "").includes(":")) withColon++
}
console.log(`rows carrying importProjectFile: ${rows.length}`)
for (const [l, n] of [...byLang.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${l.padEnd(14)} ${n}`)
console.log(`of those, rows whose target_external CONTAINS a colon: ${withColon}`)
console.log("(a branch that fires only when target_external has NO colon cannot touch the colon-bearing families)")
