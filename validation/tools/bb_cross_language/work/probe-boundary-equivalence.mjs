// validation/tools/bb_cross_language/work/probe-boundary-equivalence.mjs
// Compares the handler's OLD project-wide boundary declaration with the engine's
// index-backed, language-FAMILY-aware symbolBoundaryGap, on the reference store.
import Database from "better-sqlite3"

const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(DB, { readonly: true })

const FAM = (a) => `CASE lower(${a}.language) WHEN 'tsx' THEN 'typescript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(${a}.language) END`

const timeIt = (fn) => {
  const t = process.hrtime.bigint()
  const v = fn()
  return { v, ms: Number(process.hrtime.bigint() - t) / 1e6 }
}

// OLD: raw-label comparison that the handler ships today.
const oldSymbol = (name) =>
  db
    .prepare(
      `WITH copies(id) AS (SELECT id FROM brain_symbol WHERE project_id = ? AND name = ?)
       SELECT COUNT(*) AS c FROM (
         SELECT r.id FROM brain_relationship r
           JOIN copies c ON c.id = r.source_symbol_id
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
           JOIN brain_file tf ON tf.id = ts.file_id
          WHERE COALESCE(r.is_cross_language,0) = 0 AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language
         UNION
         SELECT r.id FROM brain_relationship r
           JOIN copies c ON c.id = r.target_symbol_id
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
           JOIN brain_file tf ON tf.id = ts.file_id
          WHERE COALESCE(r.is_cross_language,0) = 0 AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language
       )`,
    )
    .get(P, name)

// NEW: the engine's family-aware, index-backed statement (verbatim from
// src/lsp/cross_language_hover.ts symbolBoundaryGap).
const newSymbol = (name) =>
  db
    .prepare(
      `SELECT COUNT(*) AS c FROM (
         SELECT r.id FROM brain_symbol s
           CROSS JOIN brain_relationship r ON r.source_symbol_id = s.id AND r.is_cross_language = 0
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file sf ON sf.id = s.file_id
           JOIN brain_file tf ON tf.id = ts.file_id
          WHERE s.name = ? AND r.project_id = ?
            AND sf.language IS NOT NULL AND tf.language IS NOT NULL
            AND ${FAM("sf")} <> ${FAM("tf")}
         UNION
         SELECT r.id FROM brain_symbol s
           CROSS JOIN brain_relationship r ON r.target_symbol_id = s.id AND r.is_cross_language = 0
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
           JOIN brain_file tf ON tf.id = s.file_id
          WHERE s.name = ? AND r.project_id = ?
            AND sf.language IS NOT NULL AND tf.language IS NOT NULL
            AND ${FAM("sf")} <> ${FAM("tf")}
       )`,
    )
    .get(name, P, name, P)

console.log("name                            OLD(raw,ms)      NEW(family,ms)")
for (const name of ["dispose", "handleSemanticSearch", "_test_query_router_integration", "main", "get", "build"]) {
  const o = timeIt(() => oldSymbol(name))
  const n = timeIt(() => newSymbol(name))
  console.log(
    `${name.padEnd(32)} ${String(o.v.c).padStart(6)} ${o.ms.toFixed(1).padStart(8)}ms ${String(n.v.c).padStart(6)} ${n.ms.toFixed(1).padStart(8)}ms`,
  )
}

// The project-wide denominator the handler computes inline today.
const oldProject = timeIt(() =>
  db
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ? AND COALESCE(r.is_cross_language,0) = 0
          AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language`,
    )
    .get(P),
)
console.log(`\nOLD project-wide boundary: ${oldProject.v.c} rows in ${oldProject.ms.toFixed(0)} ms (per call)`)

// The phase record already computed this population at index time.
const meta = db.prepare(`SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'last_cross_language_phase'`).get(P)
console.log(`phase record: ${meta?.value}`)
db.close()
