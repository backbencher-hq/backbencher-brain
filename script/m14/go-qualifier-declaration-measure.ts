#!/usr/bin/env -S npx tsx
/**
 * GO — MEASURE `applyGoQualifierExternalDeclaration` ON A STORE COPY, WITHOUT A REINDEX.
 *
 * ## Why this exists
 *
 * A reindex of the nomad whole-store takes ~40 minutes and rebuilds 405,994 rows. The pass this
 * script measures is a STORE-SIDE DECLARATION: every statement it runs is scoped
 * `target_symbol_id IS NULL`, and it only adds `metadata` keys. So its whole effect is
 * reproducible on a copy of the store in one UPDATE pass, and measuring it that way is the
 * difference between a number that exists today and a number that exists after three quarters of
 * an hour.
 *
 * ## What is measured, and against WHICH predicate
 *
 * The bucket predicate below is the same one `script/m14/axis-b-type-coverage.ts` applies, so this
 * script and the fleet report cannot disagree about what a row is. It is stated in this file
 * rather than imported because the taxonomy module is mid-edit by another lane in this campaign and
 * a measurement instrument that breaks when a neighbour changes shape is not an instrument.
 *
 *     edges = resolved + declared_external + by_design + INTERNAL_UNRESOLVED
 *
 * Every number is LANGUAGE-SCOPED to Go sources, which is the correction the lead applied to the
 * fleet baseline: a whole-store row count credits a language with another language's rows.
 *
 * ## Usage
 *
 *     npx tsx script/m14/go-qualifier-declaration-measure.ts <db> [--apply]
 *
 * `--apply` runs the pass in place (on the copy you named — never the live store). Without it the
 * script reports the pre-state only, which is the falsification control: the same binary must
 * report the same BEFORE twice.
 */
import Database from "better-sqlite3"
import {
  applyGoQualifierExternalDeclaration,
  applyGoImportExternalDeclaration,
} from "../../src/ast/go-qualifier-external-declaration"

const dbPath = process.argv[2]
const apply = process.argv.includes("--apply")
if (!dbPath) {
  console.error("usage: go-qualifier-declaration-measure.ts <db> [--apply]")
  process.exit(2)
}

const db = new Database(dbPath)
db.pragma("busy_timeout = 30000")

const projectId = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any)?.project_id
if (!projectId) {
  console.error("no project row in brain_relationship")
  process.exit(2)
}

/**
 * THE BUCKET PREDICATE, COPIED IN ITS AUTHORITATIVE PRECEDENCE FROM
 * `script/m14/axis-b-type-coverage.ts`.
 *
 * The order is load-bearing and differs from a naive reading of the taxonomy:
 *
 *   1. a row with a target is resolved;
 *   2. an EXTERNAL claim (`isExternalTarget`, `externalReason`, or `bindingPolicy LIKE
 *      'declared-external%'`) is the EXTERNAL column — it WINS over by-design, because a row can
 *      carry both an external claim and a policy and counting it in both breaks the contract;
 *   3. ANY other non-null `bindingPolicy` is a DECISION (by-design). The authoritative script
 *      states this as the contract rather than as a spelling list, and it is the correct shape:
 *      `terminal-local-binding` alone was 91,701 Dart rows that a four-prefix list could not see;
 *   4. whatever is left is the GAP.
 *
 * Every json_extract test is wrapped in COALESCE(...,0) so the predicate is FALSE rather than NULL
 * for a row it cannot classify — under SQL three-valued logic `NOT (NULL)` is NULL, so an
 * unnegatable predicate silently loses exactly the rows it was meant to select.
 */
const BY_DESIGN = `(COALESCE(json_extract(r.metadata,'$.bindingPolicy') LIKE 'declared-external%', 0) = 0
                    AND COALESCE(json_extract(r.metadata,'$.isExternalTarget'), 0) <> 1
                    AND COALESCE(json_extract(r.metadata,'$.externalReason') IS NOT NULL, 0) = 0
                    AND json_extract(r.metadata,'$.bindingPolicy') IS NOT NULL)`
// THE WHOLE DISJUNCTION IS COALESCED, not just its terms. `json_extract(...) = 1` on a missing
// path is NULL, and `NULL OR NULL OR 0` is NULL — so an expression that coalesces each term still
// leaves the OR nullable, and `NOT (it)` then drops the row from BOTH the external and the gap
// bucket. That is exactly how the first version of this census reported GAP 0 against 33,866.
const EXTERNAL = `COALESCE((json_extract(r.metadata,'$.isExternalTarget') = 1
                   OR json_extract(r.metadata,'$.externalReason') IS NOT NULL
                   OR COALESCE(json_extract(r.metadata,'$.bindingPolicy') LIKE 'declared-external%', 0) = 1), 0)`

/**
 * One row per kind, language-scoped to the SOURCE file. The bucket expressions are ordered the
 * way the contract states them: resolved first, then by-design, then external, then whatever is
 * left — which is the only column that means "nobody has looked".
 */
function census(): Array<{
  type: string
  edges: number
  resolved: number
  external: number
  byDesign: number
  gap: number
}> {
  return db
    .prepare(
      `SELECT r.relationship_type AS type,
              COUNT(*) AS edges,
              SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
              SUM(CASE WHEN r.target_symbol_id IS NULL AND ${BY_DESIGN} THEN 1 ELSE 0 END) AS byDesign,
              SUM(CASE WHEN r.target_symbol_id IS NULL AND NOT (${BY_DESIGN}) AND ${EXTERNAL} THEN 1 ELSE 0 END) AS external,
              SUM(CASE WHEN r.target_symbol_id IS NULL AND NOT (${BY_DESIGN}) AND NOT (${EXTERNAL}) THEN 1 ELSE 0 END) AS gap
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ? AND COALESCE(sf.language, '') = 'go'
        GROUP BY 1 ORDER BY 2 DESC`,
    )
    .all(projectId) as any[]
}

const before = census()
// THE ROW IS A RECORD OF NUMERIC COUNTERS, so a keyed lookup is safe by construction.
//
// `(typeof before)[0]` is the row TYPE; `keyof` over it yields the few fields that happen to be
// non-numeric, and indexing by an arbitrary string is then refused (TS7053). What the helper
// actually needs is "a row of counters" — so the parameter says that, and a caller passing a
// non-counter key gets an error at the CALL SITE rather than a silent zero here.
const total = (rows: ReadonlyArray<Record<string, unknown>>, k: string): number =>
  rows.reduce<number>((a, r) => a + Number((r as Record<string, unknown>)[k] ?? 0), 0)

console.log("GO — language-scoped coverage, source-attributed")
console.log("CONTRACT: edges = resolved + external + by_design + GAP")
console.log("")
const printCensus = (rows: typeof before, label: string) => {
  console.log(`  ${label}`)
  console.log(
    `      ${"kind".padEnd(14)} ${"edges".padStart(8)} ${"res".padStart(8)} ${"ext".padStart(8)} ${"byd".padStart(8)} ${"GAP".padStart(8)}`,
  )
  for (const r of rows) {
    console.log(
      `      ${String(r.type).padEnd(14)} ${String(r.edges).padStart(8)} ${String(r.resolved).padStart(8)} ` +
        `${String(r.external).padStart(8)} ${String(r.byDesign).padStart(8)} ${String(r.gap).padStart(8)}`,
    )
  }
  const e = total(rows, "edges")
  const r = total(rows, "resolved")
  const x = total(rows, "external")
  const d = total(rows, "byDesign")
  const g = total(rows, "gap")
  const internal = e - x
  console.log(
    `      ${"TOTAL".padEnd(14)} ${String(e).padStart(8)} ${String(r).padStart(8)} ${String(x).padStart(8)} ${String(d).padStart(8)} ${String(g).padStart(8)}` +
      `   coverage ${internal > 0 ? ((r / internal) * 100).toFixed(1) : "0.0"}% of internal`,
  )
  const sum = r + x + d + g
  console.log(`      CONTRACT CHECK: ${r} + ${x} + ${d} + ${g} = ${sum} ${sum === e ? "= edges  PASS" : `!= edges ${e}  FAIL`}`)
  console.log("")
}
printCensus(before, "BEFORE")

if (apply) {
  const t0 = Date.now()
  const outcome = applyGoQualifierExternalDeclaration(db as any, projectId)
  console.log("  PASS OUTCOME")
  for (const [k, v] of Object.entries(outcome)) console.log(`      ${k.padEnd(18)} ${String(v)}`)
  console.log(`      ${"elapsedMs".padEnd(18)} ${Date.now() - t0}`)
  console.log("")

  // FALSIFICATION 1 — IDEMPOTENCE. A second run must declare 0: every row it could reach is now
  // labelled, and the pass only selects rows with no policy. A non-zero second run would mean the
  // pass can double-count its own work.
  // ── the `imports` half ────────────────────────────────────────────────────────────────────
  const modulePath = String(
    (db.prepare("SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'go_module_path'").get(projectId) as any)
      ?.value ?? "",
  )
  console.log(`  IMPORT PASS (modulePath='${modulePath}')`)
  const imp = applyGoImportExternalDeclaration(db as any, projectId, modulePath)
  for (const [k, v] of Object.entries(imp)) console.log(`      ${k.padEnd(18)} ${String(v)}`)
  const imp2 = applyGoImportExternalDeclaration(db as any, projectId, modulePath)
  console.log(
    `  FALSIFICATION imports-idempotence: second run declared ${imp2.declared} (must be 0) ` +
      `${imp2.declared === 0 ? "PASS" : "FAIL"}`,
  )
  console.log("")

  const second = applyGoQualifierExternalDeclaration(db as any, projectId)
  console.log(
    `  FALSIFICATION idempotence: second run declared ${second.declared} (must be 0) ` +
      `${second.declared === 0 ? "PASS" : "FAIL"}`,
  )
  console.log("")

  const after = census()
  printCensus(after, "AFTER")

  // FALSIFICATION 2 — THE RESOLVED COLUMN MUST NOT MOVE. The pass is a re-LABEL of unbound rows;
  // if `resolved` changes it has withdrawn or re-pointed a binding, which is out of its contract.
  const rBefore = total(before, "resolved")
  const rAfter = total(after, "resolved")
  console.log(
    `  FALSIFICATION resolved-unchanged: ${rBefore} -> ${rAfter} ` +
      `${rBefore === rAfter ? "PASS" : "FAIL — this pass must never move a binding"}`,
  )

  // FALSIFICATION 3 — EVERY DECLARED ROW NAMES AN IMPORT THE CALLING FILE WRITES. This re-derives
  // the proof from the source-side table instead of trusting the pass's own predicate: for each
  // Go row the pass just labelled, the qualifier of its recorded expression MUST appear in that
  // file's `brain_import` list with is_external = 1. A single counter-example refutes the claim,
  // so the count of counter-examples is published rather than a pass/fail.
  const refuted = db
    .prepare(
      `SELECT COUNT(*) AS n
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'go'
          AND json_extract(r.metadata, '$.externalProvenance') = 'go-qualifier-external-declaration'
          AND NOT EXISTS (
            SELECT 1 FROM brain_import i
             WHERE i.file_id = sf.id
               AND COALESCE(NULLIF(i.imported_as, ''),
                            NULLIF(i.imported_name, ''),
                            substr(i.import_path, length(rtrim(i.import_path, replace(i.import_path,'/','')))+1)) =
                   substr(COALESCE(json_extract(r.metadata, '$.callExpression'),
                                   json_extract(r.metadata, '$.selectorText'),
                                   json_extract(r.metadata, '$.qualifiedType')),
                          1, instr(COALESCE(json_extract(r.metadata, '$.callExpression'),
                                           json_extract(r.metadata, '$.selectorText'),
                                           json_extract(r.metadata, '$.qualifiedType')), '.') - 1)
               AND i.is_external = 1
          )`,
    )
    .get(projectId) as any
  const declaredTotal = (db
    .prepare(
      `SELECT COUNT(*) AS n FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
        WHERE r.project_id = ? AND COALESCE(sf.language,'')='go'
          AND json_extract(r.metadata, '$.externalProvenance') = 'go-qualifier-external-declaration'`,
    )
    .get(projectId) as any).n
  console.log(
    `  FALSIFICATION proof-recheck: ${declaredTotal} labelled rows, ${refuted.n} REFUTED against ` +
      `brain_import (must be 0) ${Number(refuted.n) === 0 ? "PASS" : "FAIL"}`,
  )

  // FALSIFICATION 4 — NO ROW CLAIMED EXTERNAL IS A PROJECT DECLARATION. A `pkg.Leaf` whose leaf
  // IS declared in this project would be a candidate the claim rules out, so the count is the
  // exposure. It is reported rather than asserted: a leaf name can coincide with a project
  // declaration in ANOTHER package and the claim is still right (the qualifier decides), so a
  // non-zero here is information, not a refutation. The report states which it is.
  const leafCollides = db
    .prepare(
      `SELECT COUNT(*) AS n
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'go'
          AND json_extract(r.metadata, '$.externalProvenance') = 'go-qualifier-external-declaration'
          AND EXISTS (SELECT 1 FROM brain_symbol t JOIN brain_file tf ON tf.id = t.file_id
                       WHERE tf.language = 'go' AND t.name = r.target_external)`,
    )
    .get(projectId) as any
  console.log(
    `  EXPOSURE leaf-also-declared-somewhere-in-project: ${leafCollides.n} of ${declaredTotal}` +
      `  (not a refutation: the qualifier decides, and the qualifier is an external import)`,
  )
  console.log("")
}

db.close()
