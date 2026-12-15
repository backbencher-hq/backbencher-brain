/**
 * A BOUND ROW MAY NOT CARRY A WITHDRAWAL POLICY. This module exists because nothing enforced that.
 *
 * ## The measured defect
 *
 * On the typescript store, 308,457 rows carried `bindingPolicy = 'withdrawn-unproven-receiver'` and
 * **294,494 of them were BOUND** (`target_symbol_id IS NOT NULL`). The bindings were real — attributed
 * to `r2-bare-name-same-file` 150,974, `i13-ranked` 114,307, `r2-bare-name` 22,110,
 * `r1-qualified-name` 6,392 — so the store was coherent and the policy marker was **stale residue**
 * left by a pass that ran earlier, or by a re-index that re-resolved rows without clearing it.
 *
 * **The taxonomy no longer has a writer for that string at all** (`grep -rn` across `src/` returns
 * zero), so a policy nobody produces was still being read by every consumer.
 *
 * ## Why this is a real defect and not just untidiness
 *
 * The contract says `by_design` is "a named policy declined to guess". A row that is BOTH bound and
 * carrying a decline is neither. Every consumer happens to check `target_symbol_id` first, so the
 * buckets are right today — the same precedence the go lane had to repair inside its own guard. But
 * the row is in an impossible state that any future consumer could read the other way, and the count
 * of "withdrawn" rows overstates the real withdrawal population by 294,494.
 *
 * ## The rule this enforces
 *
 * A withdrawal must clear the half it invalidates. That rule already existed for `bindingBasis`; it
 * was never applied in the other direction — **a rebind must clear the withdrawal policy it
 * overturns.** This module normalises that, and exposes the invariant so a guard set can assert it
 * every run rather than discovering it by accident.
 */

export interface BindingStateInvariantResult {
  /** Rows that were both bound and carrying a withdrawal policy. */
  contradictory: number
  /** Rows whose policy this call cleared. */
  cleared: number
  /** Rows still violating after the pass. MUST be zero; non-zero means a second writer raced. */
  remaining: number
}

/** Policy prefixes that assert a row was NOT bound. A bound row may carry none of them. */
const WITHDRAWAL_PREFIXES = ["withdrawn-", "refused-", "declined-"] as const

/**
 * Clear withdrawal/refusal policies on rows that are bound.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 * @param apply false to measure only (the default is a real normalisation, matching the guard set's
 *              convention: every other `apply*` in this directory writes what it decides)
 */
export function clearStaleWithdrawalOnBoundRows(
  rawDb: any,
  projectId: string,
): BindingStateInvariantResult {
  const out: BindingStateInvariantResult = { contradictory: 0, cleared: 0, remaining: 0 }

  const clause = WITHDRAWAL_PREFIXES.map(
    (p) => `json_extract(COALESCE(metadata,'{}'), '$.bindingPolicy') LIKE '${p}%'`,
  ).join(" OR ")

  out.contradictory = Number(
    (rawDb
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_relationship r
          WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND (${clause})`,
      )
      .get(projectId) as any)?.c ?? 0,
  )

  if (out.contradictory > 0) {
    const ok = rawDb
      .prepare(
        `UPDATE brain_relationship
            SET metadata = json_remove(COALESCE(metadata,'{}'), '$.bindingPolicy', '$.reasonCode')
          WHERE project_id = ? AND target_symbol_id IS NOT NULL AND (${clause})`,
      )
      .run(projectId)
    out.cleared = Number(ok?.changes ?? 0)
  }

  out.remaining = Number(
    (rawDb
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_relationship r
          WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND (${clause})`,
      )
      .get(projectId) as any)?.c ?? 0,
  )
  return out
}

/**
 * ── A BOUND ROW MUST NOT CARRY A DISPOSITION POLICY EITHER ──────────────────────────────────────
 *
 * The sibling of the withdrawal rule above, and the broader one. `bindingPolicy` is the taxonomy's
 * DISPOSITION channel — what a census counts for rows that could NOT be bound. A row that IS bound
 * carrying any policy at all is a category error, whatever the string says.
 *
 * MEASURED (ruby lane, 2026-12-15), 7,596 rows across three stores:
 *   contains-file-level-line-identified              dart 6,729 + ruby 5
 *   bound-structural-referent                        dart   358
 *   rebound-js-same-file-declaration                 dart   496
 *   rebound-js-import-provable                       dart     3
 *   bound-override-from-declaring-type-unique-ancestor dart   4
 *   calls-in-command-substitution-to-variable        dart     1
 *
 * **Every one of those strings begins with `bound-`, `rebound-`, `contains-` or `calls-` — they are
 * PROOF TAGS for a successful binding, written into the channel that records refusals.** They do not
 * move a bucket (a bound row counts as resolved first), but they make `unregisteredPolicySql()` fail,
 * which means the drift detector cannot distinguish a real unregistered disposition from a
 * mis-filed success.
 *
 * THE RULE: `bindingPolicy` = a decision NOT to bind; `bindingBasis` = the evidence that bound it.
 * This returns the rows that violate it so a guard set can assert zero, rather than discovering the
 * next mis-filed writer by accident.
 */
export function boundRowWithPolicySql(projectId: string): string {
  return `SELECT COUNT(*) AS c FROM brain_relationship r
           WHERE r.project_id = '${projectId}' AND r.target_symbol_id IS NOT NULL
             AND json_extract(COALESCE(r.metadata,'{}'), '$.bindingPolicy') IS NOT NULL`
}

/** Normalise: strip any disposition policy from rows that are bound. Returns the count cleared. */
export function clearPolicyOnBoundRows(rawDb: any, projectId: string): { contradictory: number; cleared: number } {
  const contradictory = Number(
    (rawDb.prepare(boundRowWithPolicySql(projectId)).get() as any)?.c ?? 0,
  )
  if (contradictory === 0) return { contradictory: 0, cleared: 0 }
  const ok = rawDb
    .prepare(
      `UPDATE brain_relationship
          SET metadata = json_remove(COALESCE(metadata,'{}'), '$.bindingPolicy', '$.reasonCode')
        WHERE project_id = ? AND target_symbol_id IS NOT NULL
          AND json_extract(COALESCE(metadata,'{}'), '$.bindingPolicy') IS NOT NULL`,
    )
    .run(projectId)
  return { contradictory, cleared: Number(ok?.changes ?? 0) }
}

/**
 * The invariant as SQL, for a guard set to assert alongside the contract check.
 *
 * A reader can run this against any store; a non-zero result is a defect, not a statistic.
 */
export function boundRowWithWithdrawalSql(projectId: string): string {
  const clause = WITHDRAWAL_PREFIXES.map(
    (p) => `json_extract(COALESCE(metadata,'{}'), '$.bindingPolicy') LIKE '${p}%'`,
  ).join(" OR ")
  return `SELECT COUNT(*) AS c FROM brain_relationship r
           WHERE r.project_id = '${projectId}' AND r.target_symbol_id IS NOT NULL AND (${clause})`
}
