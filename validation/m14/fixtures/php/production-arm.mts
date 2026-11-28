/**
 * PHP PRODUCTION ARM — what the graph a user queries actually carries, per label.
 *
 * WHY THIS IS NOT THE INCOMING GATE. The gate resolves a MODEL of the analyzer's endpoints
 * (bare/qualified names, the owner channel). Production additionally runs this lane's reconcilers
 * (`reconcilePhpTypeTargets` binds heritage/type rows by canonical namespace identity,
 * `reconcilePhpProjectOverrides` owns override facts, `reconcilePhpFunctionTargets` binds function
 * spells). On phpunit the two disagree by tens of points on `extends` (gate 1,193/3,116; production
 * 1,951/2,123), so a lane that quoted only the gate would understate — or only production would
 * overstate the analyzer. This instrument states the production column with its SQL, on an index
 * built by `bin/bb index <repo>` with `BB_DATA_DIR=<dir>`.
 *
 * It is READ-ONLY over the database and writes one JSON artifact:
 *
 *   BB_PHP_DB=/tmp/bb-php-after/projects/<id>/brain.db \
 *     npx tsx validation/m14/fixtures/php/production-arm.mts --repo=phpunit \
 *     --json=validation/m14/measurements/php-production-phpunit-2026-11-28.json
 *
 * Exit 0 measured · 2 no database.
 */
import { createRequire } from "node:module"
import { writeFileSync } from "node:fs"

const nodeRequire = createRequire(import.meta.url)
const Database = nodeRequire("better-sqlite3")
const dbPath = process.env.BB_PHP_DB
if (!dbPath) {
  console.error("REFUSED: set BB_PHP_DB to a bb project brain.db (opened read-only).")
  process.exit(2)
}
const arg = (name: string, fallback: string) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const repo = arg("repo", "unknown")
const jsonOut = arg("json", "")
const db = new Database(dbPath, { readonly: true })

const LABELS = ["calls", "uses", "contains", "imports", "references", "exports", "extends", "implements", "overrides", "instantiates", "mixes_in", "part_of"]
const rows: Record<string, { edges: number; resolved: number; crossFile: number }> = {}
for (const label of LABELS) {
  // PHP-SOURCED rows only: a php project's database also holds the other admitted languages
  // (js/sql/xml in phpunit, phtml helpers in phpmyadmin), and folding them in would report a
  // language rate for a project.
  const r = db.prepare(`
    SELECT COUNT(*) AS edges, SUM(r.target_symbol_id IS NOT NULL) AS resolved, SUM(r.is_cross_file = 1) AS crossFile
    FROM brain_relationship r
    JOIN brain_symbol src ON src.id = r.source_symbol_id
    JOIN brain_file f ON f.id = src.file_id
    WHERE f.language = 'php' AND r.relationship_type = ?
  `).get(label) as any
  rows[label] = { edges: Number(r.edges ?? 0), resolved: Number(r.resolved ?? 0), crossFile: Number(r.crossFile ?? 0) }
}
// File-scoped labels (imports/exports/part_of) have no source symbol; count them on their own.
const fileScoped: Record<string, { edges: number; resolved: number }> = {}
for (const label of ["imports", "exports", "part_of"]) {
  const r = db.prepare(`
    SELECT COUNT(*) AS edges, SUM(target_symbol_id IS NOT NULL) AS resolved
    FROM brain_relationship WHERE relationship_type = ? AND source_symbol_id IS NULL AND project_id IN (
      SELECT DISTINCT f.project_id FROM brain_file f WHERE f.language = 'php'
    )
  `).get(label) as any
  fileScoped[label] = { edges: Number(r.edges ?? 0), resolved: Number(r.resolved ?? 0) }
}
const receiver = db.prepare(`
  SELECT json_extract(r.metadata, '$.receiverTypeEvidence') AS evidence, COUNT(*) AS n,
         SUM(target_symbol_id IS NOT NULL) AS resolved
  FROM brain_relationship r JOIN brain_symbol src ON src.id = r.source_symbol_id
  JOIN brain_file f ON f.id = src.file_id
  WHERE f.language = 'php' AND r.relationship_type = 'calls' GROUP BY 1
`).all() as any[]

// THE SHARED-RESOLVER CONTRACT, checked from the production side: no PHP row may bind ACROSS a
// language, and no BOUND row may still carry a refusal marker (a marker describes a refusal, so it
// cannot survive a binding).
const crossLanguage = db.prepare(`
  SELECT r.relationship_type AS label, COUNT(*) AS n
  FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file sf ON sf.id = s.file_id
  JOIN brain_symbol t ON t.id = r.target_symbol_id
  JOIN brain_file tf ON tf.id = t.file_id
  WHERE sf.language = 'php' AND tf.language != 'php'
  GROUP BY 1
`).all() as any[]
const staleMarkers = (db.prepare(`
  SELECT COUNT(*) AS n FROM brain_relationship
  WHERE target_symbol_id IS NOT NULL AND json_extract(metadata, '$.bindingPolicy') IS NOT NULL
`).get() as any).n

const artifact = {
  instrument: "validation/m14/fixtures/php/production-arm.mts",
  repo,
  measured: new Date().toISOString(),
  scope: "whole project index; every relationship row in the database",
  labels: rows,
  fileScoped,
  receiverEvidence: receiver,
  crossLanguageBindings: crossLanguage,
  boundRowsWithRefusalMarker: Number(staleMarkers),
}
console.log(`${repo}: ${LABELS.length} labels measured`)
for (const [label, r] of Object.entries(rows)) {
  const pct = r.edges ? ((100 * r.resolved) / r.edges).toFixed(1) : "n/a"
  console.log(`  ${label.padEnd(13)} ${String(r.edges).padStart(8)} edges  ${String(r.resolved).padStart(8)} resolved (${pct}%)  cross-file ${r.crossFile}`)
}
console.log(`  file-scoped imports/exports/part_of: ${JSON.stringify(fileScoped)}`)
console.log(`  receiver evidence: ${JSON.stringify(receiver)}`)
console.log(`  cross-language bindings: ${crossLanguage.length === 0 ? "NONE" : JSON.stringify(crossLanguage)}  ·  bound rows with a refusal marker: ${staleMarkers}`)
if (jsonOut) {
  writeFileSync(jsonOut, JSON.stringify(artifact, null, 2) + "\n")
  console.log(`  artifact: ${jsonOut}`)
}
db.close()
