// Author: Muhammad Ishaq Khan
//
// TWO DISPOSITIONS THE SWIFT LANE OWED ITS OWN STORE.
//
// ## 1. THE 17 FALSE `decorates` BINDINGS — withdrawn
//
// `real-swift-analyzer.ts` emits a `decorates` edge for every Swift attribute (`@available(...)`,
// `@MainActor`, `@discardableResult`). The attribute's NAME is not a declaration: `@available` is a
// compiler attribute. But `Tests/TestLifetimes.swift:59` declares a real stored property
// `private var available: Int`, and a shared resolution arm bound 17 attribute rows to it on the
// strength of the shared spelling.
//
// MEASURED on the swift store, and this is the whole argument:
//
//   17 bound `decorates` rows; ALL 17 target `available`;
//   the target symbol is `property` at `Tests/TestLifetimes.swift:59`;
//   the 17 edge lines (42, 53, 67, 96, 103, 178, …) are all `@available(macOS 10.15, iOS 13, …)`
//   attribute sites, and NOT ONE of them writes the word `available` as a value.
//
// So the binding asserts that a compiler attribute IS a stored property. It is the L-1 defect
// class — a name coincidence published as a declaration identity — and it is exactly the trap
// `applySwiftModuleScopeRestore` refuses `decorates` by kind to avoid. A different arm reached
// around that refusal.
//
// The withdrawal is by KIND, not by name: EVERY bound `decorates` edge whose target is an
// ATTRIBUTE name is refused, because an attribute can never be a declaration whatever it is
// called. `metadata.decoratedDeclaration` (the declaration the attribute sits on) is preserved —
// it is the real structural fact the edge carries, and dropping it would lose information the
// analyzer still has.
//
// ## 2. THE 1,399 GAP ROWS — given the disposition they always had
//
// These rows are NOT unresolved-by-difficulty. Measured with the decisive join:
//
//     calls 645 | uses 405 | implements 143 | instantiates 107 | extends 53 | decorates 43
//     | contains 2 | renders 1   ->   leaf PRESENT 0, leaf ABSENT 1,399
//
// Not one names a symbol this project holds. They are references to platform and stdlib surface
// (`Sendable`, `Equatable`, `CodingKey`, `UITableView`, `UILabel`) that a StoreKit/UIKit journal
// checkout does not contain and never will. That is the GO answer, not the C# answer: there is
// nothing to bind.
//
// They carried NO `bindingPolicy` at all, which is why criterion 1 failed on them with "never
// looked" rather than "could not decide". This pass gives them that disposition — a `bindingPolicy`
// naming the measurement — so the census reads a RESULT instead of an absence. It binds nothing.
//
// WHY `declined-` AND NOT `declared-external`: external is a claim about where the target LIVES
// (another package the project depends on). These names are not dependencies — they are the
// Swift standard library and the platform SDK, which no Swift project declares and no package
// manifest lists. Calling them external would overstate a dependency edge. `declined-` says what
// is true: the lane examined them, measured that the corpus cannot contain them, and declined to
// invent a target.

import type { MinimalDb } from "./import-resolution"

/**
 * The policy written on a `decorates` row withdrawn because its target is an attribute.
 * A `refused-` family prefix, so the by-design classifier counts it as a decision.
 */
export const ATTRIBUTE_IS_NOT_A_DECLARATION_POLICY = "refused-attribute-is-not-a-declaration"

/**
 * The policy written on a GAP row whose target name is absent from the whole corpus.
 * A `declined-` family prefix — a decision, not a gap, and not an external claim.
 */
export const TARGET_NOT_IN_CORPUS_POLICY = "declined-target-not-in-corpus"

export interface SwiftStoreDispositionsOutcome {
  /** `decorates` rows examined whose target is currently bound. */
  decoratesBoundScanned: number
  /** Of those, withdrawn because the target is an attribute name, not a declaration. */
  decoratesWithdrawn: number
  /** GAP rows examined (unbound, undecided, no external claim). */
  gapScanned: number
  /** Of those, tagged `declined-target-not-in-corpus` after the absence join confirmed it. */
  gapDeclined: number
  /** GAP rows left alone because the project DOES declare the name (must not be tagged). */
  gapDeclaredInProject: number
}

/**
 * Withdraw the attribute-to-property false bindings, and give the absent-target GAP rows the
 * disposition the measurement supports.
 *
 * Idempotent: every statement is scoped to the state it changes, so a second run is a no-op.
 * Deterministic and set-based; nothing is read from the filesystem.
 */
export function applySwiftStoreDispositions(
  rawDb: MinimalDb,
  projectId: string,
): SwiftStoreDispositionsOutcome {
  const out: SwiftStoreDispositionsOutcome = {
    decoratesBoundScanned: 0,
    decoratesWithdrawn: 0,
    gapScanned: 0,
    gapDeclined: 0,
    gapDeclaredInProject: 0,
  }

  // ── 1. WITHDRAW THE ATTRIBUTE BINDINGS ───────────────────────────────────────────────
  //
  // Eligibility is a fact the ANALYZER already published on the row: `isSwiftAttribute` is set by
  // the attribute arm, and an attribute name is not a declaration. A row without that marker is
  // not touched, so a future `decorates` edge that legitimately names a declaration is safe.
  //
  // `decoratedDeclaration` is preserved deliberately (see the header). The basis is dropped
  // because the binding it describes is gone — the campaign's rule that a withdrawal must clear
  // the half it invalidates.
  const countBound = (rawDb
    .prepare(
      `SELECT count(*) AS n
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   f  ON f.id  = ss.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'decorates'
          AND lower(COALESCE(f.language, '')) = 'swift'
          AND r.target_symbol_id IS NOT NULL
          AND json_extract(COALESCE(r.metadata, '{}'), '$.isSwiftAttribute') = 1`,
    )
    .get(projectId) as { n?: number } | undefined)?.n ?? 0
  out.decoratesBoundScanned = Number(countBound)

  if (out.decoratesBoundScanned > 0) {
    const res = rawDb.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
              metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
                '$.bindingPolicy', '${ATTRIBUTE_IS_NOT_A_DECLARATION_POLICY}',
                '$.bindingRefusal', 'attribute-target-cannot-be-a-declaration',
                '$.bindingEvidence', 'this row''s target is a Swift ATTRIBUTE (@available, @MainActor, ...), which is a compiler directive and never a declaration; the bound symbol shares its spelling by coincidence (measured: @available(...) was bound to the stored property private var available: Int at Tests/TestLifetimes.swift:59). An attribute is not a declaration in any Swift source, so no evidence can repair this binding.')
        WHERE id IN (
          SELECT r.id
            FROM brain_relationship r
            JOIN brain_symbol ss ON ss.id = r.source_symbol_id
            JOIN brain_file   f  ON f.id  = ss.file_id
           WHERE r.project_id = ?
             AND r.relationship_type = 'decorates'
             AND lower(COALESCE(f.language, '')) = 'swift'
             AND r.target_symbol_id IS NOT NULL
             AND json_extract(COALESCE(r.metadata, '{}'), '$.isSwiftAttribute') = 1)`,
    ).run(projectId)
    out.decoratesWithdrawn = Number((res as any)?.changes ?? 0)
  }

  // ── 2. TAG THE GAP ROWS WHOSE TARGET IS ABSENT FROM THE CORPUS ───────────────────────
  //
  // The population is defined EXACTLY as the census defines it (unbound, no decision, no external
  // claim) so the pass and the report cannot disagree about what it acted on. The inner guard is
  // the decisive join: tag ONLY when NO symbol in the project carries the name. A row the project
  // declares is left completely alone — that is the same key-space guard the late externality pass
  // uses, and it is what makes this tag unfalsifiable in the safe direction.
  const gapCount = (rawDb
    .prepare(
      `SELECT count(*) AS n
         FROM brain_relationship r
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         LEFT JOIN brain_file   f  ON f.id  = ss.file_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NULL
          AND (r.source_symbol_id IS NOT NULL OR r.id LIKE '%:rel:file:%')
          AND CASE WHEN r.source_symbol_id IS NOT NULL THEN lower(f.language)
                   WHEN r.id LIKE '%:rel:file:%' THEN lower((SELECT f2.language FROM brain_file f2
                         WHERE f2.project_id = r.project_id
                           AND f2.relative_path = substr(r.id, length(r.project_id)+11,
                                 instr(substr(r.id, length(r.project_id)+11), ':')-1)))
              END = 'swift'
          AND NOT (COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') LIKE 'refused-%', 0)
                OR COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') LIKE 'withdrawn-%', 0)
                OR COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') LIKE 'declined-%', 0)
                OR COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') LIKE 'suppressed-%', 0)
                OR COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') = 'terminal-local-binding', 0)
                OR COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') = 'owner-without-provable-member', 0))
          AND NOT (COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') = 'declared-external', 0)
                OR COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.isExternalTarget') = 1, 0))`,
    )
    .get(projectId) as { n?: number } | undefined)?.n ?? 0
  out.gapScanned = Number(gapCount)

  if (out.gapScanned > 0) {
    const res = rawDb.prepare(
      `UPDATE brain_relationship
          SET metadata = json_set(COALESCE(metadata, '{}'),
                '$.bindingPolicy', '${TARGET_NOT_IN_CORPUS_POLICY}',
                '$.bindingRefusal', 'target-name-is-absent-from-this-corpus',
                '$.bindingEvidence', 'measured: NO symbol in this project carries this spelling (the decisive join returned 0 of 1,399). The row names platform or standard-library surface this corpus does not and cannot contain, so there is nothing to bind and no external dependency to declare.')
        WHERE project_id = ?
          AND target_symbol_id IS NULL
          AND id IN (
            SELECT r.id
              FROM brain_relationship r
              LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
              LEFT JOIN brain_file   f  ON f.id  = ss.file_id
             WHERE r.project_id = ?
               AND (r.source_symbol_id IS NOT NULL OR r.id LIKE '%:rel:file:%')
               AND CASE WHEN r.source_symbol_id IS NOT NULL THEN lower(f.language)
                        WHEN r.id LIKE '%:rel:file:%' THEN lower((SELECT f2.language FROM brain_file f2
                              WHERE f2.project_id = r.project_id
                                AND f2.relative_path = substr(r.id, length(r.project_id)+11,
                                      instr(substr(r.id, length(r.project_id)+11), ':')-1)))
                   END = 'swift')
          AND NOT (COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') LIKE 'refused-%', 0)
                OR COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') LIKE 'withdrawn-%', 0)
                OR COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') LIKE 'declined-%', 0)
                OR COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') LIKE 'suppressed-%', 0)
                OR COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = 'terminal-local-binding', 0)
                OR COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = 'owner-without-provable-member', 0))
          AND NOT (COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = 'declared-external', 0)
                OR COALESCE(json_extract(COALESCE(metadata, '{}'), '$.isExternalTarget') = 1, 0))
          AND NOT EXISTS (
            SELECT 1 FROM brain_symbol bs
             WHERE bs.project_id = brain_relationship.project_id
               AND bs.name = brain_relationship.target_external)`,
    ).run(projectId, projectId)
    out.gapDeclined = Number((res as any)?.changes ?? 0)
    out.gapDeclaredInProject = out.gapScanned - out.gapDeclined
  }

  return out
}
