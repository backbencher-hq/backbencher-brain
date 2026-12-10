/**
 * `brain_relationship.is_cross_file` — ONE derivation of "is this edge across files?"
 *
 * THE DEFECT THIS CLOSES (IDX-016 / IDX-017). Every resolution arm wrote the flag with
 * its own copy of this expression:
 *
 *     is_cross_file = CASE WHEN <target_file> != COALESCE(
 *         (SELECT file_id FROM brain_symbol WHERE brain_symbol.id = brain_relationship.source_symbol_id), ''
 *     ) THEN 1 ELSE 0 END
 *
 * For a **FILE-LEVEL** row — the shape the store writes when the analyzer's actor is a
 * MODULE rather than a symbol (`exports`, file-level `uses`/`calls`/`imports`) —
 * `source_symbol_id` is NULL. The subquery therefore yields NULL, `COALESCE(..., '')`
 * yields the empty string, and `<target_file> != ''` is TRUE for every possible target.
 * So the arm wrote `is_cross_file = 1` on every file-level row regardless of where the
 * target actually lived.
 *
 * The same NULL, read through a DIFFERENT arm that used `<>` and therefore produced
 * NULL (not 0, not 1), left rows at whatever a previous writer had stored — which is how
 * the store ended up holding BOTH directions of the error rather than one. Measured on
 * the reference corpus: 1,573 rows claiming "across files" while the target is in the
 * row's own file, and 174 rows claiming "same file" while the target is in another.
 *
 * WHY IT IS WORTH FIXING RATHER THAN TOLERATING. `is_cross_file = 1` is what the
 * enrichment pass turns into the agent-readable sentence **"across files"** in
 * `brain_relationship.context`, and the flag is read by migration planning
 * (`migration-source.ts`, as `isCrossFile`) and by the visualization engine. A row that
 * says "across files" about a same-file target is a stored falsehood that a reader cannot
 * distinguish from a fact.
 *
 * THE INVARIANT. There is exactly one true statement available without inference:
 *
 *     is_cross_file == (source_file != target_file)
 *
 * where `source_file` is the source SYMBOL's file for an attributed row, and
 * `source_external` — the store's own record of the file actor — for a file-level row.
 * `source_external` holds a project-relative path (it equals `brain_file.relative_path`),
 * so it resolves to a file id directly.
 *
 * WHY A SHARED EXPRESSION AND NOT FIVE MORE COPIES. The previous defect in this area
 * (IDX-014) was a fix that landed at one of N sites. A rule spelled once per writer is N
 * chances to forget, and these writers are spread across `import-resolution.ts`,
 * `parallel-indexer.ts` and several targeted repairs. This module is the single place the
 * rule is stated; every writer asks it for the SQL instead of remembering the CASE.
 *
 * WHAT THIS DOES *NOT* DO. It does not choose a target, and it does not touch
 * `target_basis` or `binding_quality`. It answers one question about endpoints that are
 * already decided.
 */

/**
 * The SQL for the source file's `brain_file.id`, tolerant of a FILE-LEVEL row.
 *
 * `sourceSymbolIdExpr` is a SQL expression yielding the row's `source_symbol_id`;
 * `sourceExternalExpr` yields its `source_external`. Both are parameterised rather than
 * hardcoded so a caller with a table alias (`r.source_symbol_id`) and a caller with an
 * unaliased UPDATE target get the same rule.
 *
 * Returns `NULL` when neither the symbol nor the external spelling resolves to a file —
 * which the caller must treat as "unknown", never as "same file". A row whose source file
 * cannot be identified has no honest answer to a question about two files, and 0 is a
 * CLAIM (they are the same), not the absence of one.
 */
export function sourceFileIdSql(sourceSymbolIdExpr = "brain_relationship.source_symbol_id", sourceExternalExpr = "brain_relationship.source_external", projectIdExpr = "brain_relationship.project_id"): string {
  return `COALESCE(
      (SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = ${sourceSymbolIdExpr}),
      (SELECT sbf.id FROM brain_file sbf
        WHERE sbf.project_id = ${projectIdExpr} AND sbf.relative_path = ${sourceExternalExpr})
    )`
}

/**
 * The SQL for the target file's `brain_file.id`, or NULL when the row is unbound.
 *
 * An unbound row (`target_symbol_id IS NULL`) has no second file, so it has no
 * cross-file question to answer. Writers that DETACH a target correctly write 0 beside
 * `target_symbol_id = NULL`; this function is for the arms that BIND.
 */
export function targetFileIdSql(targetSymbolIdExpr = "brain_relationship.target_symbol_id"): string {
  return `(SELECT ts.file_id FROM brain_symbol ts WHERE ts.id = ${targetSymbolIdExpr})`
}

/**
 * THE RULE, in SQL: `is_cross_file` for a row whose target is already decided.
 *
 * Three outcomes, and the third matters:
 *   · 1 — both endpoints resolved to files and the files differ;
 *   · 0 — both endpoints resolved and the files are the same;
 *   · **the row's PREVIOUS value** — an endpoint is unresolved, so no honest answer
 *     exists. The expression deliberately does not overwrite a value it cannot compute.
 *     Returning a bare 0 here was the second half of the defect: it turned "I do not
 *     know" into the assertion "same file", and that is how 174 cross-file rows came to
 *     be stored saying they were not.
 *
 * `previousExpr` defaults to the column itself, so an UPDATE keeps an undecidable row
 * exactly as it was rather than inventing a value.
 */
export function crossFileSql(opts: {
  sourceSymbolIdExpr?: string
  sourceExternalExpr?: string
  projectIdExpr?: string
  targetSymbolIdExpr?: string
  previousExpr?: string
} = {}): string {
  const src = sourceFileIdSql(opts.sourceSymbolIdExpr, opts.sourceExternalExpr, opts.projectIdExpr)
  const tgt = targetFileIdSql(opts.targetSymbolIdExpr)
  const previous = opts.previousExpr ?? "brain_relationship.is_cross_file"
  return `CASE
      WHEN ${src} IS NULL OR ${tgt} IS NULL THEN ${previous}
      WHEN ${src} <> ${tgt} THEN 1
      ELSE 0
    END`
}

/**
 * The invariant as a predicate that selects rows VIOLATING it — the form a gate needs.
 *
 * `wrong1` is a row that claims "across files" while both endpoints are the same file;
 * `wrong0` claims "same file" while the endpoints differ. They are reported separately
 * because they have different causes (an over-eager COALESCE versus a NULL comparison
 * that collapsed to 0) and a single "N wrong" number would hide which one regressed.
 */
export function crossFileViolationSql(where: { sourceSymbolIdExpr?: string; sourceExternalExpr?: string; projectIdExpr?: string; targetSymbolIdExpr?: string; storedExpr?: string } = {}): string {
  const src = sourceFileIdSql(where.sourceSymbolIdExpr, where.sourceExternalExpr, where.projectIdExpr)
  const tgt = targetFileIdSql(where.targetSymbolIdExpr)
  const stored = where.storedExpr ?? "brain_relationship.is_cross_file"
  // PARENTHESISED, and that is not cosmetic. This predicate is composed into a larger
  // WHERE by every caller, and an un-parenthesised AND-chain adopted the caller's trailing
  // `AND …` into its LAST conjunct — measured 2026-12-09: the composed count read 11,702
  // where the correct value was 3,501, and the difference was not visible in the number.
  // A predicate that is only correct when it happens to be the final clause of a WHERE is
  // a trap, so it ships with its own grouping.
  return `(${src} IS NOT NULL AND ${tgt} IS NOT NULL AND ${stored} IS NOT NULL
      AND ${stored} <> (CASE WHEN ${src} <> ${tgt} THEN 1 ELSE 0 END))`
}

/** Row-level form of the rule, for writers that compute the flag in TypeScript. */
export function crossFileValue(sourceFileId: string | null | undefined, targetFileId: string | null | undefined, previous: number | null | undefined): number | null {
  if (sourceFileId == null || targetFileId == null) return previous ?? null
  return sourceFileId !== targetFileId ? 1 : 0
}
