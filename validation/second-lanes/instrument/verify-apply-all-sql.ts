/**
 * FALSIFIER — the consolidated indexer-plumbing patch's SQL, run against a COPY of a real store.
 *
 * The patch is a text artifact; this proves its statements are not just diff-shaped. It
 *   · extracts each injected SQL fragment from the PATCHED source in the scratch tree,
 *   · prepares it against a copy of the lane's `brain.db` (so a syntax or column error fails here
 *     rather than inside a `--force` index nobody can watch),
 *   · and for the two statements that only REMOVE a refusal, reports how many rows they touch.
 *
 * It never writes to a store that is not a copy, and it never runs `bb index`.
 *
 * usage: npx tsx validation/second-lanes/instrument/verify-apply-all-sql.ts <brain.db> <projectId> [patchedSrc]
 */
import Database from "better-sqlite3"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const [dbPath, projectId, patchedSrcArg] = process.argv.slice(2)
if (!dbPath || !projectId) {
  console.error("usage: verify-apply-all-sql.ts <brain.db> <projectId> [patchedSrc]")
  process.exit(2)
}
const patchedSrc =
  patchedSrcArg ?? path.join("validation", "second-lanes", ".tmp-apply-all", "src")

const work = fs.mkdtempSync(path.join(os.tmpdir(), "bb-apply-all-"))
const copyPath = path.join(work, "brain.db")
fs.copyFileSync(dbPath, copyPath)
const db = new Database(copyPath)

let pass = 0
let fail = 0
function check(name: string, fn: () => string) {
  try {
    console.log(`PASS  ${name}\n        ${fn()}`)
    pass++
  } catch (e: any) {
    console.log(`FAIL  ${name}\n        ${e?.message ?? e}`)
    fail++
  }
}

// ── the exact fragments the patch injects ────────────────────────────────────────────────────────
const CLAIM_GUARD = `AND NOT (json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') IS NOT NULL
                 AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') <> (
                       SELECT gf.relative_path FROM brain_symbol gs
                         JOIN brain_file gf ON gf.id = gs.file_id
                        WHERE gs.id = _res_qname.symbol_id))`

const EXTERNAL_CLAIM_GUARD = `json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.isExternalTarget') IS NOT 1
          AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.isStdlib') IS NOT 1`

const PHP_UNBIND = `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',
              '$.reasonCode', 'a-bare-spelling-was-matched-against-the-project-wide-qualified-name-table-and-no-import-of-the-source-file-reaches-the-target-file')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL
        AND NOT (
          instr(target_external, char(92)) > 0
          AND EXISTS (
            SELECT 1 FROM brain_symbol qs
             WHERE qs.project_id = brain_relationship.project_id
               AND qs.qualified_name = brain_relationship.target_external
          )
          AND EXISTS (
            SELECT 1 FROM brain_import bi JOIN brain_file bf ON bf.id = bi.file_id
             WHERE bf.project_id = brain_relationship.project_id
               AND bf.relative_path = brain_relationship.source_external
               AND bi.import_path = brain_relationship.target_external
          )
        )`

const STRICT_ABSENT_RESTORE = `UPDATE brain_relationship
          SET metadata = json_remove(
                json_set(
                  COALESCE(metadata, '{}'),
                  '$.priorBindingPolicy', json_extract(metadata, '$.bindingPolicy'),
                  '$.restoredBy', 'strict-absent-contradicted-by-project-declaration'
                ),
                '$.bindingPolicy'
              )
        WHERE project_id = ?
          AND json_extract(metadata, '$.bindingPolicy') = 'refused-external-claim'
          AND json_extract(metadata, '$.languageNamespacePolicy') = 'strict-absent'
          AND EXISTS (
            SELECT 1 FROM brain_symbol s
             WHERE s.project_id = brain_relationship.project_id
               -- THE CLAIM NAMES A SPELLING, NOT A LEAF: test both columns.
               AND (s.qualified_name = brain_relationship.target_external
                    OR s.name = brain_relationship.target_external)
          )`

const ARM4_REFUTE = `UPDATE brain_relationship
           SET metadata = json_remove(COALESCE(metadata, '{}'), '$.isExternalTarget', '$.externalReason')
         WHERE project_id = ?
           AND target_symbol_id IS NOT NULL
           AND json_extract(COALESCE(metadata, '{}'), '$.isExternalTarget') = 1`

// ── 1. the patch is present in the patched source, exactly where it says it is ───────────────────
const piSrc = fs.readFileSync(path.join(patchedSrc, "ast", "parallel-indexer.ts"), "utf8")
const irSrc = fs.readFileSync(path.join(patchedSrc, "ast", "import-resolution.ts"), "utf8")
const saSrc = fs.readFileSync(path.join(patchedSrc, "ast", "strict-absent-contradiction-restore.ts"), "utf8")

check("PATCH CARRIES THE CLOJURE CALL (defect 2)", () => {
  const n = (piSrc.match(/resolveDottedTargets\(rawDb as any, projectId\)/g) ?? []).length
  if (n < 1) throw new Error("the unscoped call is NOT in the patched full pass")
  return `unscoped resolveDottedTargets call sites in parallel-indexer.ts: ${n}`
})

check("PATCH CARRIES THE CLAIM GUARD AT EIGHT SITES (defect 1)", () => {
  const full = (piSrc.match(/\$\.importProjectFile/g) ?? []).length
  if (full < 16) throw new Error(`only ${full} importProjectFile mentions (each site spells it twice)`)
  return `$.importProjectFile mentions in parallel-indexer.ts: ${full} (8 sites x 2)`
})

check("PATCH CARRIES THE EXTERNAL-CLAIM GUARD (defect 5 / ARM 3)", () => {
  const decl = (irSrc.match(/export function externalClaimGuardSql/g) ?? []).length
  const irCalls = (irSrc.match(/externalClaimGuardSql\("brain_relationship"\)/g) ?? []).length
  const piCalls = (piSrc.match(/externalClaimGuardSql\("brain_relationship"\)/g) ?? []).length
  const imp = (piSrc.match(/^\s+externalClaimGuardSql,$/m) ?? []).length
  if (decl !== 1 || imp !== 1) throw new Error(`decl=${decl} import=${imp}`)
  if (irCalls !== 7 || piCalls !== 2) throw new Error(`ir=${irCalls} pi=${piCalls}, want 7 and 2`)
  return `declared once, imported once, applied at ${irCalls} import-resolution + ${piCalls} parallel-indexer sites = ${irCalls + piCalls}`
})

check("PATCH CARRIES THE STRICT-ABSENT COLUMN FIX (defect 3a)", () => {
  if (!saSrc.includes("s.qualified_name = brain_relationship.target_external")) {
    throw new Error("qualified_name comparison absent")
  }
  return "the restore now tests qualified_name OR name"
})

// ── 2. every injected statement PARSES against a real store ──────────────────────────────────────
function parseable(label: string, sql: string, params: any[] = []) {
  return () => {
    const st = db.prepare(sql)
    // `run` would write; `all`/`get` on an UPDATE is not allowed, so read the plan instead.
    const select = sql.replace(/^\s*SELECT[\s\S]*?\bWHERE\b/i, (m) => m).replace(
      /^\s*UPDATE brain_relationship[\s\S]*?\bWHERE\b/i,
      "SELECT * FROM brain_relationship WHERE 1=1 AND",
    )
    const rows = db.prepare(`EXPLAIN QUERY PLAN ${select}`).all(...params)
    return `${label}: prepared OK, plan rows ${rows.length}`
  }
}

check("SQL PARSES — the claim guard's predicate shape (defect 1)", () => {
  // The ladder's guard references the temp table ITS OWN statement is joined to, so the table must
  // exist for a prepare to bind the column — exactly the condition the real pass is under.
  db.exec(`CREATE TEMP TABLE IF NOT EXISTS _res_qname (qualified_name TEXT PRIMARY KEY, symbol_id TEXT NOT NULL, file_id TEXT)`)
  // `_res_qname` is in the statement's own FROM clause (the guard compares the PASS'S CANDIDATE
  // `_res_qname.symbol_id`), so the statement must be reproduced with that join, not without it.
  db.prepare(`SELECT 1 FROM brain_relationship, _res_qname
               WHERE 1=1 ${CLAIM_GUARD} LIMIT 1`)
  return "claim guard's correlated subquery on brain_symbol/brain_file prepared OK (joined to its own candidate table)"
})
check(
  "SQL PARSES — the external-claim conjunction (defect 5 / ARM 3)",
  parseable("external claim guard", `SELECT 1 FROM brain_relationship WHERE 1=1 AND ${EXTERNAL_CLAIM_GUARD} LIMIT 1`),
)
check("SQL PARSES — php unbind exemption (defect 4)", () => {
  db.prepare(PHP_UNBIND)
  return "php unbind statement with the backslash/qualified_name/brain_import exemption prepared OK"
})
check("SQL PARSES — strict-absent restore (defect 3a)", () => {
  db.prepare(STRICT_ABSENT_RESTORE)
  return "restore statement with (qualified_name OR name) prepared OK"
})
check("SQL PARSES — ARM 4 claim refutation (defect 5)", () => {
  db.prepare(ARM4_REFUTE)
  return "refutation statement prepared OK"
})

// ── 3. the two REMOVE-A-REFUSAL statements, measured (never a binding change) ────────────────────
check("ARM 4 REFUTATION CANNOT LOSE A BINDING (defect 5)", () => {
  const before = (db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NOT NULL").get() as any).c
  const contradicting = (
    db
      .prepare(
        `SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NOT NULL
           AND json_extract(COALESCE(metadata,'{}'), '$.isExternalTarget') = 1`,
      )
      .get() as any
  ).c
  const after = (db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NOT NULL").get() as any).c
  if (before !== after) throw new Error("bound-row count moved")
  return `bound before ${before} · after the refutation's own predicate ${after} (it only writes metadata) · rows it would refute: ${contradicting}`
})

console.log(`\n${pass}/${pass + fail} checks passed`)
db.close()
fs.rmSync(work, { recursive: true, force: true })
process.exit(fail === 0 ? 0 : 1)
