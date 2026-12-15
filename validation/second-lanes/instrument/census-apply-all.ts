/**
 * CENSUS — how many rows each of the six defects can recover, read from a lane's real store.
 *
 * Read-only. It reports the POPULATIONS the six hunks act on, not a prediction of what a re-index
 * will produce (that requires the acceptance test in APPLY-ALL-README.md). Every count names the
 * column it reads so it can be re-checked.
 *
 * usage: npx tsx validation/second-lanes/instrument/census-apply-all.ts <brain.db> <projectId> [label]
 */
import Database from "better-sqlite3"

const [dbPath, projectId, label] = process.argv.slice(2)
if (!dbPath || !projectId) {
  console.error("usage: census-apply-all.ts <brain.db> <projectId> [label]")
  process.exit(2)
}
const db = new Database(dbPath, { readonly: true })
const one = (sql: string, ...a: any[]): number => {
  try {
    return Number((db.prepare(sql).get(...a) as any)?.c ?? 0)
  } catch (e: any) {
    console.log(`    (query failed: ${e.message})`)
    return -1
  }
}

const J = (k: string) => `json_extract(COALESCE(metadata, '{}'), '${k}')`

const total = one("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?", projectId)
const bound = one(
  "SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NOT NULL",
  projectId,
)

console.log(`\n=== ${label ?? projectId} ===`)
console.log(`  relationships            ${total}`)
console.log(`  bound                    ${bound}`)
console.log(`  unbound                  ${total - bound}`)

// Defect 1 — rows claiming a project file, and how many are bound INTO A DIFFERENT file.
const claimed = one(
  `SELECT COUNT(*) c FROM brain_relationship r
    WHERE r.project_id = ? AND ${J("$.importProjectFile")} IS NOT NULL`,
  projectId,
)
const misbound = one(
  `SELECT COUNT(*) c FROM brain_relationship r
    WHERE r.project_id = ?
      AND r.target_symbol_id IS NOT NULL
      AND ${J("$.importProjectFile")} IS NOT NULL
      AND ${J("$.importProjectFile")} <> (
            SELECT gf.relative_path FROM brain_symbol gs JOIN brain_file gf ON gf.id = gs.file_id
             WHERE gs.id = r.target_symbol_id)`,
  projectId,
)
console.log(`  D1 claimed importProjectFile        ${claimed}`)
console.log(`  D1 ...bound to a DIFFERENT file     ${misbound}   <- the mis-binds the guard removes`)

// Defect 2 — qualified `calls` rows (dotted/slashed spellings) and how many are bound.
const qualSpelled = one(
  `SELECT COUNT(*) c FROM brain_relationship
    WHERE project_id = ? AND relationship_type = 'calls' AND target_external IS NOT NULL
      AND (instr(target_external, '.') > 0 OR instr(target_external, '/') > 0 OR instr(target_external, ':') > 0)`,
  projectId,
)
const qualBound = one(
  `SELECT COUNT(*) c FROM brain_relationship
    WHERE project_id = ? AND relationship_type = 'calls' AND target_symbol_id IS NOT NULL
      AND target_external IS NOT NULL
      AND (instr(target_external, '.') > 0 OR instr(target_external, '/') > 0 OR instr(target_external, ':') > 0)`,
  projectId,
)
console.log(`  D2 qualified calls                  ${qualBound} / ${qualSpelled} bound`)

// Defect 3 — strict-absent claims on a spelling the project DECLARES (the column bug's population).
const saScanned = one(
  `SELECT COUNT(*) c FROM brain_relationship
    WHERE project_id = ? AND ${J("$.languageNamespacePolicy")} = 'strict-absent'`,
  projectId,
)
const saDeclaredQualified = one(
  `SELECT COUNT(*) c FROM brain_relationship r
    WHERE r.project_id = ? AND ${J("$.languageNamespacePolicy")} = 'strict-absent'
      AND EXISTS (SELECT 1 FROM brain_symbol s
                   WHERE s.project_id = r.project_id
                     AND s.qualified_name = r.target_external)`,
  projectId,
)
console.log(`  D3 strict-absent claims             ${saScanned}`)
console.log(`  D3 ...name DECLARED (qualified_name) ${saDeclaredQualified}   <- what s.name could not see`)

// Defect 4 — the php bare-leaf refusal population and how much of it carries a backslash.
const r1Refused = one(
  `SELECT COUNT(*) c FROM brain_relationship
    WHERE project_id = ? AND ${J("$.bindingPolicy")} = 'refused-r1-bare-leaf-unscoped'`,
  projectId,
)
const r1Backslash = one(
  `SELECT COUNT(*) c FROM brain_relationship r
    WHERE r.project_id = ? AND ${J("$.bindingPolicy")} = 'refused-r1-bare-leaf-unscoped'
      AND instr(r.target_external, char(92)) > 0
      AND EXISTS (SELECT 1 FROM brain_symbol qs
                   WHERE qs.project_id = r.project_id AND qs.qualified_name = r.target_external)
      AND EXISTS (SELECT 1 FROM brain_import bi JOIN brain_file bf ON bf.id = bi.file_id
                   WHERE bf.project_id = r.project_id
                     AND bf.relative_path = r.source_external
                     AND bi.import_path = r.target_external)`,
  projectId,
)
console.log(`  D4 refused-r1-bare-leaf-unscoped    ${r1Refused}`)
console.log(`  D4 ...php exemption would keep      ${r1Backslash}`)

// Defect 5 — rows BOUND and stamped external: the contradiction ARM 4 counts.
const extBound = one(
  `SELECT COUNT(*) c FROM brain_relationship
    WHERE project_id = ? AND target_symbol_id IS NOT NULL
      AND (${J("$.isExternalTarget")} = 1 OR ${J("$.isStdlib")} = 1)`,
  projectId,
)
const extBoundLeafEqual = one(
  `SELECT COUNT(*) c FROM brain_relationship r
    JOIN brain_symbol s ON s.id = r.target_symbol_id
    WHERE r.project_id = ? AND ${J("$.isExternalTarget")} = 1
      AND (r.target_external = s.name
           OR r.target_external LIKE '%.' || s.name
           OR r.target_external LIKE '%/' || s.name)`,
  projectId,
)
console.log(`  D5 bound + external claim           ${extBound}   <- ARM 4 population`)
console.log(`  D5 ...leaf-equal bound (provable)   ${extBoundLeafEqual}`)

// The refusal classes the stage invariant watches.
const classes = db
  .prepare(
    `SELECT ${J("$.bindingPolicy")} AS k, COUNT(*) c FROM brain_relationship
      WHERE project_id = ? AND ${J("$.bindingPolicy")} IS NOT NULL GROUP BY k ORDER BY c DESC LIMIT 8`,
  )
  .all(projectId) as Array<{ k: string; c: number }>
console.log("  refusal classes (top 8):")
for (const r of classes) console.log(`    ${String(r.c).padStart(7)}  ${r.k}`)

db.close()
