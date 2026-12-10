// validation/tools/bb_cross_language/work/profile-phases.ts
//
// WHERE THE 11 s GOES — a per-phase profile of bb_cross_language's handler on the
// reference store (SampleApp, 981,126 relationship rows, 4 flagged). Read-only:
// the database is opened read-only and nothing is written.
//
// Phases are timed in the SAME order the handler runs them, against the real
// engine module (src/lsp/cross_language_hover.ts) and a verbatim copy of the
// handler's boundary statement, so the numbers are attributable to a phase and
// not to a reimplementation.
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/profile-phases.ts [symbol]
import Database from "better-sqlite3"

const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const name = process.argv[2] ?? "dispose"

const db = new Database(DB, { readonly: true })
const eng = await import("../../../../src/lsp/cross_language_hover.ts")

const ms = (fn: () => unknown): number => {
  const t = process.hrtime.bigint()
  fn()
  return Number(process.hrtime.bigint() - t) / 1e6
}

const rows: Array<{ phase: string; ms: number; detail: string }> = []
const phase = (label: string, fn: () => { detail?: string }) => {
  let detail = ""
  const msTaken = ms(() => {
    const r = fn()
    detail = r?.detail ?? ""
  })
  rows.push({ phase: label, ms: Math.round(msTaken * 10) / 10, detail })
}

phase("resolveCrossLanguageName", () => {
  const r = eng.resolveCrossLanguageName(db, P, name)
  return { detail: r ? `match=${r.match} candidates=${r.candidates}` : "null" }
})

phase("storedCrossLanguageFactsByName (all 6 statements)", () => {
  const r = eng.storedCrossLanguageFactsByName(db, P, name)
  return {
    detail: `copies=${r.copyCount} storedRows=${r.storedRowCount} facts=${r.facts.length} memberFacts=${r.memberFacts.length}`,
  }
})

// The six statements inside storedCrossLanguageFactsByName, timed individually so
// a single dominating statement is visible rather than averaged into the total.
const stmts = db
  .prepare(
    `SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name IN ('brain_relationship','brain_symbol','brain_file')`,
  )
  .all() as Array<{ name: string }>
void stmts

phase("boundaryGap: symbol-scoped statement", () => {
  const r = db
    .prepare(
      `WITH copies(id) AS (
         SELECT id FROM brain_symbol WHERE project_id = ? AND name = ?
       )
       SELECT COUNT(*) AS c FROM (
         SELECT r.id
           FROM brain_relationship r
           JOIN copies c   ON c.id  = r.source_symbol_id
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file sf   ON sf.id = ss.file_id
           JOIN brain_file tf   ON tf.id = ts.file_id
          WHERE COALESCE(r.is_cross_language, 0) = 0
            AND sf.language IS NOT NULL AND tf.language IS NOT NULL
            AND sf.language <> tf.language
         UNION
         SELECT r.id
           FROM brain_relationship r
           JOIN copies c   ON c.id  = r.target_symbol_id
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file sf   ON sf.id = ss.file_id
           JOIN brain_file tf   ON tf.id = ts.file_id
          WHERE COALESCE(r.is_cross_language, 0) = 0
            AND sf.language IS NOT NULL AND tf.language IS NOT NULL
            AND sf.language <> tf.language
       )`,
    )
    .get(P, name) as { c: number }
  return { detail: `unmechanised=${r.c}` }
})

phase("boundaryGap: PROJECT-WIDE statement", () => {
  const r = db
    .prepare(
      `SELECT COUNT(*) AS c
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf   ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf   ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND COALESCE(r.is_cross_language, 0) = 0
          AND sf.language IS NOT NULL AND tf.language IS NOT NULL
          AND sf.language <> tf.language`,
    )
    .get(P) as { c: number }
  return { detail: `projectBoundary=${r.c}` }
})

phase("storeFlagged COUNT", () => {
  const r = db
    .prepare("SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND COALESCE(is_cross_language,0)=1")
    .get(P) as { n: number }
  return { detail: `flagged=${r.n}` }
})

phase("store MAX(time_updated)", () => {
  db.prepare(
    "SELECT MAX(time_updated) AS t FROM brain_relationship WHERE project_id = ? AND COALESCE(is_cross_language,0)=1",
  ).get(P)
  return { detail: "" }
})

const total = rows.reduce((a, b) => a + b.ms, 0)
for (const r of rows) console.log(`${r.ms.toFixed(1).padStart(9)} ms  ${r.phase}${r.detail ? `  [${r.detail}]` : ""}`)
console.log(`${total.toFixed(1).padStart(9)} ms  SUM of phases above (summed separately, not one call)`)
db.close()
