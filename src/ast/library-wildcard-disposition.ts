/**
 * A `library:*` IMPORT NAMES A LIBRARY, NOT A DECLARATION — and no resolver can ever bind it.
 *
 * ## The evidence, measured rather than argued
 *
 * Dart's `import 'dart:async'` emits an `imports` row whose target is the library shown as
 * `dart:async:*`. The trailing `:*` is the language saying "the whole library". A SYMBOL cannot
 * satisfy that, because a library is not a symbol.
 *
 * MEASURED on the dart store — the decisive pair of numbers:
 *
 *     rows whose target ends in ':*'          5,009   of which BOUND:  0
 *     rows naming dart:<lib>:<Symbol>            62   of which BOUND: 53
 *
 * So the resolver binds a library-qualified SYMBOL 85% of the time and a library WILDCARD exactly
 * never. That is not a coverage failure to work on; it is a row shape that admits no binding, and
 * until it is dispositioned it sits in GAP where it reads as "nobody has looked".
 *
 * ## Why this is a disposition and not a refusal to try
 *
 * The distinction matters under criterion 1: GAP means nobody has looked, and `by_design` means a
 * named policy declined to guess. These 5,009 rows HAVE been looked at — this file is the looking —
 * and the answer is that the question is malformed. A `library:*` edge is a real, correct edge: the
 * file genuinely depends on that library. It simply has no single declaration as its target, which
 * is a fact about the code, not a defect in the resolver.
 *
 * ## Scope
 *
 * Language-agnostic by construction (the `:*` shape is the same in every ecosystem that emits a
 * library node — Dart's `dart:x`, JS's `pkg:*` re-exports, Go's package imports). It is applied
 * fleet-wide but MEASURED only where it fires; a language with zero such rows is unaffected.
 */

export interface LibraryWildcardDispositionResult {
  /** Rows whose target is a `library:*` wildcard. */
  scanned: number
  /** Rows given the disposition. */
  disposed: number
  /** Rows unexpectedly carrying a target — a wildcard that resolved, which would falsify the premise. */
  alreadyResolved: number
}

export const LIBRARY_WILDCARD_POLICY = "by-design-import-names-a-library-wildcard"

/**
 * Give every unresolved `library:*` import a named disposition.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 */
export function applyLibraryWildcardDisposition(
  rawDb: any,
  projectId: string,
): LibraryWildcardDispositionResult {
  const out: LibraryWildcardDispositionResult = { scanned: 0, disposed: 0, alreadyResolved: 0 }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name, r.target_symbol_id AS tid
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.target_external LIKE '%:*'
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL`,
    )
    .all(projectId) as Array<{ id: string; name: string; tid: string | null }>

  const dispose = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', 'the-target-is-a-library-wildcard-a-whole-library-is-not-a-declaration-so-no-symbol-can-satisfy-it',
              '$.libraryName', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    // FALSIFY THE PREMISE ON EVERY ROW: if a wildcard ever bound, the argument above is wrong and
    // this function must not park it as by-design.
    if (r.tid != null) { out.alreadyResolved++; continue }
    const library = String(r.name).slice(0, -2)
    const ok = dispose.run(LIBRARY_WILDCARD_POLICY, library, r.id, projectId)
    if (Number(ok?.changes ?? 0) > 0) out.disposed++
  }
  return out
}
