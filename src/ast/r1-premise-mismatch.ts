// Author: Muhammad Ishaq Khan
//
// A WITHDRAWAL WHOSE PREMISE DOES NOT HOLD FOR THE LANGUAGE — named, counted, and quotable.
//
// ## The defect this file closes
//
// `applyR1ScopingRefusal` withdraws a bare-leaf binding when the SOURCE FILE cannot reach the
// TARGET FILE through its imports. That premise is correct for JS/Python, where a file must import
// what it uses. It is FALSE for four languages measured so far — Dart, Go, Kotlin and Swift — whose
// module semantics do not require a per-file import for an intra-module reference.
//
// In every one of those languages the withheld rows are therefore not decisions at all: they are
// internal references nobody resolved, filed under a policy whose text asserts a decision was made.
// The registry entry for swift states this as: the label is honest about the ACT and false about the
// EPISTEMIC STATUS.
//
// ## Why a NEW POLICY NAME is not the fix
//
// The obvious repair — rename the rows to a policy that says what happened — was measured and
// REJECTED. `refused-r1-bare-leaf-unscoped` is not only a label; it is a RESTORE CHANNEL that four
// other lanes select on:
//
//     dart-library-reachability.ts:221   WHERE bindingPolicy = 'refused-r1-bare-leaf-unscoped'
//     go-same-package-rebind.ts:40       GO_REPAIRABLE_POLICIES includes it
//     csharp-r1-namespace-reachability.ts:112  R1_REFUSAL_POLICY
//     csharp-static-qualifier-rebind.ts:59     R1_CALL_REFUSAL_POLICY
//     js-same-file-preference.ts:254
//
// Renaming the string would silently disable every one of those repairs — a fix that breaks four
// lanes to improve one label. It is the campaign's "fix landed at one of N sites" defect inverted.
//
// A second reason, and it is decisive on its own: ANY policy beginning `refused-` or `declined-`
// classifies as by_design (`BY_DESIGN_POLICY_PREFIXES`), so an honest-sounding name under those
// prefixes changes NOTHING about where the row lands. Verified:
//
//     refused-withdrawn-on-a-premise-foreign-to-this-language   -> by_design
//     declined-premise-does-not-apply-to-this-language          -> by_design
//
// Only a name OUTSIDE the by-design families would move the rows — and that is the honest choice
// this file documents but does NOT make unilaterally, because it changes a certified lane's
// contract. See `SWIFT-R1-PREMISE-MISMATCH.md` for the measured cost of both options.
//
// ## What this file does instead: an additive marker
//
// It writes `metadata.premiseMismatch` on each affected row. That is additive, cannot break a
// selector, is idempotent, and makes the population COUNTABLE BY A FIELD rather than by prose:
//
//     SELECT count(*) FROM brain_relationship
//      WHERE json_extract(metadata, '$.premiseMismatch') = 'r1-import-reachability'
//
// A reader — or a census, or the registry — can then quote the number without trusting a paragraph.

import type { MinimalDb } from "./import-resolution"

/** The marker value: which guard, and why its premise fails here. */
export const R1_PREMISE_MISMATCH = "r1-import-reachability"

/** The languages whose module semantics make r1's import-reachability premise invalid. */
export const R1_PREMISE_MISMATCH_LANGUAGES = ["swift", "dart", "go", "kotlin"] as const

export interface PremiseMismatchOutcome {
  /** Rows examined (unbound, still carrying the r1 refusal). */
  scanned: number
  /** Rows tagged `metadata.premiseMismatch`. */
  tagged: number
}

/**
 * MARK every unbound row that the r1 guard withdrew under a premise this language does not have.
 *
 * Scope is deliberately precise:
 *  - the row still carries `refused-r1-bare-leaf-unscoped` (the guard's own label),
 *  - the row is still unbound (a later restore arm already fixed it? then it is not mislabelled),
 *  - the source file's language is one whose module semantics invalidate the premise.
 *
 * It writes ONE metadata key and nothing else. It does not change `bindingPolicy`, so no selector
 * and no census total moves. Idempotent by construction.
 */
export function markPremiseMismatchedWithdrawals(
  rawDb: MinimalDb,
  projectId: string,
): PremiseMismatchOutcome {
  const out: PremiseMismatchOutcome = { scanned: 0, tagged: 0 }

  // The language scope, expressed once. A relationship's source is either a symbol or a FILE; for a
  // file-level row the path is encoded in the row id, so a naive inner join would drop the lane's
  // own file-level rows (measured: it hides 45 of this lane's, and 445 store-wide).
  const scope = `
    CASE WHEN r.source_symbol_id IS NOT NULL THEN lower(f.language)
         WHEN r.id LIKE '%:rel:file:%' THEN lower((SELECT f2.language FROM brain_file f2
               WHERE f2.project_id = r.project_id
                 AND f2.relative_path = substr(r.id, length(r.project_id)+11,
                       instr(substr(r.id, length(r.project_id)+11), ':')-1)))
    END`
  const langs = R1_PREMISE_MISMATCH_LANGUAGES.map((l) => `'${l}'`).join(", ")

  out.scanned = Number(
    (
      rawDb
        .prepare(
          `SELECT count(*) AS n
             FROM brain_relationship r
             LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             LEFT JOIN brain_file   f  ON f.id  = ss.file_id
            WHERE r.project_id = ?
              AND r.target_symbol_id IS NULL
              AND json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'
              AND ${scope} IN (${langs})`,
        )
        .get(projectId) as any
    )?.n ?? 0,
  )
  if (out.scanned === 0) return out

  const res = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.premiseMismatch', '${R1_PREMISE_MISMATCH}',
              '$.premiseMismatchProof', 'withdrawn by the r1 scoping guard, whose premise is that a source file must IMPORT what it reaches. Measured false for this language: a module is one flat namespace, so an intra-module reference needs no import statement. The withdrawal is therefore not a decision - it is an unresolved INTERNAL row filed under a policy whose text asserts a decision was made.')
        WHERE id IN (
          SELECT r.id
            FROM brain_relationship r
            LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
            LEFT JOIN brain_file   f  ON f.id  = ss.file_id
           WHERE r.project_id = ?
             AND r.target_symbol_id IS NULL
             AND json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'
             AND ${scope} IN (${langs})
             AND json_extract(COALESCE(r.metadata, '{}'), '$.premiseMismatch') IS NULL)`,
  ).run(projectId)
  out.tagged = Number((res as any)?.changes ?? 0)
  return out
}
