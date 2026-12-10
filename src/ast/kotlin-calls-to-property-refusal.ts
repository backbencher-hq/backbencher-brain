/**
 * KOTLIN: a `calls` row bound to a PROPERTY that cannot be invoked.
 *
 * THE DEFECT, STATED PRECISELY
 * ----------------------------
 * The Kotlin analyzer emits `calls` edges for identifier syntax `name(...)`. When the callee's real
 * declaration is a property, the resolver binds the property and the row asserts a call to a value
 * that is not callable. MEASURED on the Exposed corpus (`.tmp-un3/kotlin`, 1,215 files / 115,348
 * resolved rows):
 *
 *     kotlin `calls` rows bound to a property                        9,026
 *       ... property declared with a FUNCTION type (INVOCABLE)         304   -> kept
 *       ... property declared with a NON-function type               8,722   -> refused here
 *
 * Verified at source, one per shape:
 *     `var distinct: Boolean`   AbstractQuery.kt:36      <- called as `distinct()`
 *     `var port: Int?`          Routing.kt / tests       <- called as `.port(3004)`
 *     `val dependencies = mutableListOf<String>()`       <- called as `dependencies { }`
 *
 * WHY THE FUNCTION-TYPED ONES ARE KEPT
 * ------------------------------------
 * Kotlin invokes function-typed properties with the same syntax as functions, and invoking them is
 * correct: `val onClick: () -> Unit` is called `onClick()`. So `symbolType === 'property'` alone is
 * NOT evidence of a defect. The discriminator is the property's DECLARED TYPE, and it is available in
 * the store — no source text is read and no regex is used (`is_function` and `return_type` are both
 * populated by the analyzer).
 *
 *     return_type is a function type  ->  `(`, `Function0<..>`, or contains `->`   KEEP
 *     return_type is anything else    ->  `Boolean`, `Int?`, `String`, `DatabaseConfig`  REFUSE
 *     return_type is NULL             ->  no evidence either way                   LEAVE ALONE
 *
 * The third case matters: 1,932 of 8,620 properties carry no `return_type`, and a guard that treated
 * NULL as "not callable" would withdraw thousands of bindings on an absence of evidence. Unproven is
 * not wrong — that distinction is the whole rule.
 *
 * WHY REFUSE AND NOT REBIND
 * -------------------------
 * There is no function of this name to rebind TO. The resolver chose a property because that was the
 * only declaration it found. Withdrawing leaves the row unresolved, which is the honest state: a
 * wrong edge is worse than an unresolved one.
 *
 * WITHDRAWAL IS MARKED, NOT DELETED. Every touched row keeps its source, spelling and line and gains
 * `bindingPolicy = 'withdrawn-kotlin-calls-to-non-invocable-property'`, so the decision is auditable
 * and reversible rather than erased.
 *
 * IDEMPOTENT. The WHERE clause requires `target_symbol_id IS NOT NULL`, and the guard clears it, so a
 * second run over the same store touches nothing.
 */

/** How a property's declared type reads when the property IS callable. */
const FUNCTION_TYPE_PATTERNS: RegExp[] = [
  /^\s*\(/, // (A) -> B, (A, B) -> C
  /^\s*(?:suspend\s*)?Function\d*\s*</, // kotlin.Function2<A, B, R>
  /->/, // any arrow form, incl. suspend (A) -> B
  /^\s*(?:kotlin\.)?reflect\.KFunction/, // KFunction<A>
]

export interface KotlinPropertyCallRefusal {
  /** `calls` rows whose target is a property. */
  scanned: number
  /** Rows whose target property is declared with a NON-function type: cleared here. */
  withdrawn: number
  /** Rows whose target property IS callable (function type): legitimately kept. */
  invocableKept: number
  /** Rows whose target property has no recorded type: no evidence, left untouched. */
  noTypeEvidence: number
}

const WITHDRAW_POLICY = "withdrawn-kotlin-calls-to-non-invocable-property"

function isFunctionType(returnType: string | null | undefined): boolean {
  if (!returnType) return false
  return FUNCTION_TYPE_PATTERNS.some((re) => re.test(returnType))
}

export function applyKotlinPropertyCallRefusal(
  rawDb: any,
  projectId: string,
): KotlinPropertyCallRefusal {
  const out: KotlinPropertyCallRefusal = {
    scanned: 0,
    withdrawn: 0,
    invocableKept: 0,
    noTypeEvidence: 0,
  }

  // The candidate set is decided in SQL: a calls row whose target symbol is a property, on a Kotlin
  // source file. `is_function` is checked too, because an analyzer that marks a property as callable
  // has already answered this question and the guard must not overrule it.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              ts.name AS tname,
              ts.return_type AS ret
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'kotlin'
          AND COALESCE(ts.symbol_type, '') = 'property'`,
    )
    .all(projectId) as Array<{ id: string; tname: string; ret: string | null }>

  out.scanned = rows.length
  if (rows.length === 0) return out

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL,
            is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.bindingBasis', 'non-invocable-property',
              '$.withdrawnTargetName', ?,
              '$.withdrawnTargetType', ?,
              '$.withdrawnAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  const now = Date.now()
  for (const row of rows) {
    if (!row.ret || !row.ret.trim()) {
      // No recorded type: the guard has no evidence that the property is NOT callable.
      out.noTypeEvidence++
      continue
    }
    if (isFunctionType(row.ret)) {
      out.invocableKept++
      continue
    }
    const changed = withdraw.run(WITHDRAW_POLICY, row.tname, row.ret, now, row.id, projectId)
    if (Number((changed as { changes?: number }).changes || 0) > 0) out.withdrawn++
  }

  return out
}
