// THE INVARIANT, as the Lead specified it:
//
//   is_cross_file == (source_file != target_file)
//   where source_file = source_external for FILE-LEVEL rows (source_symbol_id IS NULL)
//   and     source_file = the source symbol's file for attributed rows.
//
// This is checkable WITHOUT inference, because `source_external` on a file-level row
// holds the source file's project-relative path (verified: it equals brain_file.
// relative_path). Reports the two failure directions separately, as the Lead asked.
import { readdirSync } from "node:fs"
import Database from "better-sqlite3"

export type Violation = {
  id: string
  relationship_type: string
  source_file: string | null
  target_file: string | null
  stored: number
  truth: number
  file_level: boolean
}

export function dbFileOf(dataDir: string): string | null {
  const root = dataDir + "/projects"
  try {
    const hits = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => root + "/" + d.name + "/brain.db")
    return hits.length ? hits.sort()[0] : null
  } catch {
    return null
  }
}

/** Every row whose stored is_cross_file disagrees with its own endpoints. */
export function checkInvariant(dbPath: string): { rows: number; wrong1: Violation[]; wrong0: Violation[]; undecidable: number } {
  const d = new Database(dbPath, { readonly: true })
  try {
    const raw = d.prepare(`
      SELECT r.id, r.relationship_type, r.source_symbol_id, r.source_external,
             r.is_cross_file stored,
             (SELECT f.relative_path FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
               WHERE s.id = r.source_symbol_id) AS attributed_source_file,
             (SELECT f.relative_path FROM brain_file f
               WHERE f.project_id = r.project_id AND f.relative_path = r.source_external) AS resolved_source_file,
             (SELECT f.relative_path FROM brain_symbol t JOIN brain_file f ON f.id = t.file_id
               WHERE t.id = r.target_symbol_id) AS target_file
        FROM brain_relationship r
       WHERE r.target_symbol_id IS NOT NULL
         AND r.relationship_type <> 'contains'
      `).all() as any[]
    const wrong1: Violation[] = []
    const wrong0: Violation[] = []
    let undecidable = 0
    for (const r of raw) {
      const fileLevel = r.source_symbol_id === null
      // `source_external` is NOT always a project-relative path: measured on apollo-server,
      // 91 of 1,439 file-level rows spell it as a bare name ("apolloFetch", "smoke-test"),
      // which names no indexed file. Such a row has no identifiable source file, so the
      // invariant CANNOT judge it. Counting these as violations would be the classic
      // "absence read as a fact" bug — an undecidable row is not a wrong one. Excluded and
      // COUNTED, so the exclusion is visible in the result rather than silent.
      const sourceFile = fileLevel ? r.resolved_source_file : r.attributed_source_file
      if (sourceFile == null || r.target_file == null) { undecidable++; continue }
      const truth = sourceFile !== r.target_file ? 1 : 0
      const stored = Number(r.stored)
      if (stored === truth) continue
      const v: Violation = { id: r.id, relationship_type: r.relationship_type, source_file: sourceFile, target_file: r.target_file, stored, truth, file_level: fileLevel }
      if (stored === 1 && truth === 0) wrong1.push(v)
      else wrong0.push(v)
    }
    return { rows: raw.length, wrong1, wrong0, undecidable }
  } finally { d.close() }
}

if (process.argv[2]) {
  const db = dbFileOf(process.argv[2])!
  const r = checkInvariant(db)
  console.log(`rows checked: ${r.rows}   undecidable(excluded)=${r.undecidable}   wrong1(claims cross, same file)=${r.wrong1.length}   wrong0(claims same, cross file)=${r.wrong0.length}`)
  for (const v of r.wrong1.slice(0, 8)) console.log(`  wrong1 ${v.relationship_type.padEnd(10)} ${v.source_file} -> ${v.target_file} (file_level=${v.file_level})`)
  for (const v of r.wrong0.slice(0, 8)) console.log(`  wrong0 ${v.relationship_type.padEnd(10)} ${v.source_file} -> ${v.target_file} (file_level=${v.file_level})`)
}
