/**
 * TYPESCRIPT — A SAME-FILE FIELD ACCESS IS THE ONE MEMBER-ACCESS CASE THAT IS PROVABLE, SO A
 * REFUSAL THAT DISCARDED IT MUST BE UNDONE.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DEFECT THAT CREATED THIS REPAIR
 *
 * `applyP02BindingGates` statement 1a withdrew every row carrying `metadata.isFieldAccess = 1`, on
 * the stated premise that a property read *"carries no declaration identity, so it cannot be bound
 * by name"*. That premise is true IN GENERAL and false for the one case this campaign's own rule
 * singles out as provable: a member-access row whose declaration is in the CALLING FILE.
 *
 * Measured on the vscode-complete store (typescript lane, 2026-12-15): **152,152 TypeScript rows
 * withdrawn, 152,152 of them previously BOUND, 152,152 of them SAME-FILE**, 152,116 with the name
 * declared in that very file. Zero cross-file. Verified at source: `amdX.ts:37-38` declares
 * `private readonly _defineCalls` and `private _state`, and the withdrawn rows were `uses` edges on
 * those fields from `amdX.ts` itself.
 *
 * The Lead fixed the gate (`426a3fce1`) to withdraw cross-file only. That fix is correct and it
 * PREVENTS the state — it does not REPAIR it, because the fixed statement's outer predicate is
 * still `target_symbol_id IS NOT NULL` and every damaged row is already NULL. This pass is the
 * repair half, scoped exactly to the rows that fix would have kept.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS COMPLETING A CORRECTION, NOT LOOSENING A GUARD
 *
 * `refused-field-access` is a RELABEL whose premise the fix just declared wrong for the same-file
 * case. Un-refusing those rows applies the correction to rows the correction could not reach. It
 * does not re-open the question the guard asks; it re-answers it with the answer the guard now
 * gives.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE THREE GUARDS, AND WHY 26,497 ROWS ARE DELIBERATELY LEFT REFUSED
 *
 * 1. SCOPE IS THE POLICY, THE NULL TARGET, AND NOTHING ELSE. No other policy, no bound row, no
 *    other language. A row this pass did not cause is not a row it may touch.
 *
 * 2. EXACTLY ONE SAME-FILE DECLARATION OF THE NAME. This is the whole proof: the only declaration
 *    of that name in the calling file. Measured on the population: 125,619 have exactly one,
 *    36 have none, and **26,497 have SEVERAL**.
 *
 *    Those 26,497 are NOT restored, and that is the point rather than an omission. Restoring them
 *    means picking one of several same-named same-file declarations, and an arbitrary pick among
 *    peers is precisely the defect class this campaign exists to remove. Their existence is itself
 *    a finding — the OLD resolver was choosing among multiple same-named same-file fields, which
 *    is the arbitrary-pick defect stated as a number. (A line-proximity rule would settle 7,263 of
 *    them, but proximity is a heuristic and not the proof this pass requires, so they stay refused
 *    and named.)
 *
 * 3. THE RESTORE IS A RE-DERIVATION, NEVER A SNAPSHOT PLAYBACK. The target is found in the CURRENT
 *    store by (source file, name). Nothing is read from a backup, so the result is reproducible by
 *    anyone from the store alone, and a row whose declaration has since disappeared is left alone.
 *
 * IDEMPOTENT BY CONSTRUCTION: a restored row loses `bindingPolicy` and gains a `target_symbol_id`,
 * and the eligibility predicate requires BOTH the policy and a NULL target, so a second run selects
 * nothing. Asserted rather than assumed — see `applyTypeScriptFieldAccessRestore` callers, which
 * report the rerun.
 */

export interface TypeScriptFieldAccessRestoreResult {
  /** Rows carrying the refusal policy with a NULL target — the pass's whole input. */
  scanned: number
  /** Restored to the single same-file declaration of their name. */
  restored: number
  /** Left refused: several same-file declarations of the name (the ambiguous population). */
  keptAmbiguous: number
  /** Left refused: no declaration of the name in that file. */
  keptNoDeclaration: number
}

/** A restore is a RESULT and must be distinguishable from a binding that survived. */
export const TS_FIELD_ACCESS_RESTORE_BASIS = "r4-field-access-same-file-restore"

const REFUSAL_POLICY = "refused-field-access"

/**
 * Restore rows the over-broad field-access refusal withdrew, where the name has EXACTLY ONE
 * declaration in the calling file.
 *
 * @param rawDb better-sqlite3-shaped handle (`prepare`).
 * @param projectId the project whose rows are examined.
 * @param languages language scope; defaults to TypeScript/TSX. Scoping exists because the premise —
 *        "a same-file field read is provable" — was measured on TypeScript's field-declaration
 *        shapes, and a premise measured on one language's shapes must not be assumed for another.
 */
export function applyTypeScriptFieldAccessRestore(
  rawDb: any,
  projectId: string,
  languages: readonly string[] = ["typescript", "tsx"],
): TypeScriptFieldAccessRestoreResult {
  const out: TypeScriptFieldAccessRestoreResult = {
    scanned: 0,
    restored: 0,
    keptAmbiguous: 0,
    keptNoDeclaration: 0,
  }

  const langs = languages.length > 0 ? [...languages] : ["typescript", "tsx"]
  const langSql = `(${langs.map(() => "?").join(",")})`

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS leaf, ss.file_id AS srcFileId
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(sf.language) IN ${langSql}
          AND json_extract(r.metadata, '$.bindingPolicy') = ?
          AND r.target_symbol_id IS NULL
          AND COALESCE(r.target_external, '') <> ''`,
    )
    .all(projectId, ...langs, REFUSAL_POLICY) as Array<{ id: string; leaf: string; srcFileId: string }>

  /** The declarations of a NAME in one file. More than one means the row is not provable. */
  const candidatesIn = rawDb.prepare(
    `SELECT s.id AS id FROM brain_symbol s
      WHERE s.file_id = ? AND s.name = ?
      ORDER BY s.line_start IS NULL, s.line_start LIMIT 3`,
  )

  const restore = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 0,
            metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy'),
              '$.bindingBasis', ?,
              '$.fieldAccessRestore', json_object('name', ?, 'declaringFile', ?),
              '$.fieldAccessRestoreProof', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND json_extract(metadata, '$.bindingPolicy') = ?`,
  )

  for (const r of rows) {
    out.scanned++
    // A qualified spelling (`A.b`) names the member `b`; the declaration looked for is the LEAF,
    // which is the same reading the measurement used to size this population.
    const leaf = String(r.leaf)
    const name = leaf.includes(":") ? leaf.split(":").pop()! : leaf
    const cands = candidatesIn.all(String(r.srcFileId), name) as Array<{ id: string }>
    if (cands.length === 0) { out.keptNoDeclaration++; continue }
    if (cands.length > 1) { out.keptAmbiguous++; continue }
    const target = cands[0]!
    const ok = restore.run(
      target.id,
      TS_FIELD_ACCESS_RESTORE_BASIS,
      name,
      String(r.srcFileId),
      `the field-access refusal withdrew this row on a premise that does not hold here: the name ` +
        `'${name}' has EXACTLY ONE declaration in the calling file itself, which is the same-file ` +
        `case this campaign's rule singles out as provable for a member-access row`,
      r.id,
      projectId,
      REFUSAL_POLICY,
    )
    if (Number(ok?.changes ?? 0) > 0) out.restored++
  }

  return out
}
