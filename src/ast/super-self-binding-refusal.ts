/**
 * SUPER-RECEIVER SELF-BINDING REFUSAL — PORTABLE ACROSS THE JVM FAMILY.
 *
 * ## The defect
 *
 * A `super.foo()` call DENOTES THE PARENT TYPE. It can never name a declaration owned by the class
 * containing the call. So a row whose target is owned by the SAME owner as the source is wrong by
 * definition, and no evidence can make it right. That is a language fact, not a heuristic.
 *
 * ## Why this module exists next to `java-super-self-binding-refusal.ts`
 *
 * The java guard is proven and shipped, and THREE evidence documents cite its marker string
 * (`refused-java-super-self-binding`) — `RECEIVER-TYPING-FEASIBILITY.md`,
 * `SHIPPED-PIPELINE-VERIFIED.md`, `ORACLE-COVERAGE-RAISED.md`. Rewriting it to be generic would
 * change the marker or the population definition that those documents were written against, to buy
 * nothing: java's numbers are already measured and banked.
 *
 * So this module is ADDITIVE. It refuses the same fact for every non-java language that records the
 * evidence, and java keeps its own guard. Two guards, one fact, no re-litigation of a proven result.
 *
 * ## Evidence shapes, per language
 *
 * The two lanes record the receiver DIFFERENTLY, and that difference is real rather than sloppy:
 *
 *   java    `metadata.javaCallExpression` = "super.copyEntry"  — a SPELLING, compared by prefix
 *   kotlin  `metadata.kotlinCallReceiver`  = "super"           — an ENUM read from the grammar node
 *           (`navigation_expression > super_expression`, which also covers `super<B>.foo()`)
 *
 * Kotlin's is the better shape: it is a structural fact from the AST rather than a string prefix, so
 * `super<B>.foo()` is classified correctly without a second pattern. Both are supported here, and a
 * language that records neither is simply not scanned — never guessed at.
 *
 * ## What it does NOT refuse
 *
 * `this.foo()`. Java measured 136 of 160 same-owner `this` bindings as CORRECT — `this` legitimately
 * names the caller's own class. A guard that refused it would delete real bindings. Kotlin records
 * `this` as its own kind precisely so this module can leave it alone.
 *
 * ## The NULL-owner trap
 *
 * `ss.owner_symbol_id = ts.owner_symbol_id` alone would fire on two unrelated NULL owners. Both ends
 * therefore require a non-NULL owner, which is the same guard java uses and for the same reason.
 */

import type { Database as RawDatabase } from "better-sqlite3"

/** Marker written into `metadata.bindingPolicy` when this pass withdraws a row. */
export const SUPER_SELF_BINDING_POLICY = "refused-super-self-binding"

export interface SuperSelfBindingResult {
  /** Rows whose source carries super-receiver evidence for a scanned language. */
  scanned: number
  /** Withdrawn: the target is owned by the same owner as the call, which `super.` cannot mean. */
  withdrawn: number
  /** Kept: genuine super dispatch (target owned by an ancestor). */
  kept: number
  /** Per-language scan counts, so a language that stops recording evidence is visible. */
  byLanguage: Record<string, number>
}

/**
 * How one language records "this call has a `super` receiver".
 *
 * `superPredicate` is SQL evaluated inside the row predicate, receiving the alias `r`. `evidenceKey`
 * is only for logging. A language with no entry here is not scanned.
 */
const RECEIVER_EVIDENCE: Record<string, { superPredicate: string; evidenceKey: string }> = {
  // STRUCTURED: the analyzer read the grammar node, so this is an enum and not a string shape.
  // `super<B>.foo()` is `super` here too - the node is `super_expression` in both forms.
  kotlin: {
    superPredicate: `json_extract(r.metadata, '$.kotlinCallReceiver') = 'super'`,
    evidenceKey: "kotlinCallReceiver",
  },
  // SPELLING: java records the receiver-inclusive call text, so the prefix IS the evidence.
  // Listed for completeness of the rule; java's own guard runs first and this pass finds nothing
  // left to do (see the idempotence note in the wiring).
  java: {
    superPredicate: `json_extract(r.metadata, '$.javaCallExpression') LIKE 'super.%'`,
    evidenceKey: "javaCallExpression",
  },
  // TYPESCRIPT (TS-R-002). `super.m()` is a distinct `super` receiver (not an identifier), so the
  // analyzer withheld an owner and stamped `typescriptUnresolvedReceiver`, but it DID record the
  // callee expression — `calleeExpression` = "super.dispose". That spelling is the evidence the
  // guard needs, exactly like java's. A row bound by the name/owner channel to the calling class's
  // OWN member cannot be `super.` (super denotes the parent), so it is withdrawn.
  typescript: {
    superPredicate: `json_extract(r.metadata, '$.calleeExpression') LIKE 'super.%'`,
    evidenceKey: "calleeExpression",
  },
  tsx: {
    superPredicate: `json_extract(r.metadata, '$.calleeExpression') LIKE 'super.%'`,
    evidenceKey: "calleeExpression",
  },
  // STRUCTURED: the Python analyzer resolves `super().member` through the observed MRO and records
  // the receiver evidence as the enum `ownerEvidence: "super"` (real-python-analyzer.ts
  // collectSuperMemberOwners; metadata.owner is the MRO successor that declares the member). A
  // Python row with that evidence whose bound target is owned by the CALLING class is the same
  // impossible binding: `super()` cannot dispatch to the class it is written in. The predicate is
  // the enum the analyzer already writes, never a text pattern.
  python: {
    superPredicate: `json_extract(r.metadata, '$.ownerEvidence') = 'super'`,
    evidenceKey: "ownerEvidence",
  },
}

/**
 * Withdraw super-receiver self-bindings for the given languages.
 *
 * @param languages languages to scan; any with no recorded evidence shape is SKIPPED rather than
 *   guessed at, and the skip is visible because `byLanguage` simply has no entry for it.
 */
export function applySuperSelfBindingRefusal(
  rawDb: RawDatabase,
  projectId: string,
  languages: readonly string[],
): SuperSelfBindingResult {
  const result: SuperSelfBindingResult = { scanned: 0, withdrawn: 0, kept: 0, byLanguage: {} }

  const scanned = languages.filter((l) => RECEIVER_EVIDENCE[l])
  if (scanned.length === 0) return result

  const langList = scanned.map((l) => `'${l}'`).join(",")
  const superPredicate = scanned
    .map((l) => `(${RECEIVER_EVIDENCE[l].superPredicate} AND lower(sf.language) = '${l}')`)
    .join(" OR ")

  const baseFrom = `
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file   sf ON sf.id = ss.file_id
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    WHERE r.project_id = ?
      AND r.relationship_type = 'calls'
      AND r.target_symbol_id IS NOT NULL
      AND lower(sf.language) IN (${langList})
      AND (${superPredicate})
  `

  // per-language counts first, so a language whose analyzer stopped recording evidence reads as
  // `0` in the log instead of silently contributing nothing
  const perLang = rawDb
    .prepare(
      `SELECT lower(sf.language) AS lang, COUNT(*) AS c
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NOT NULL
          AND lower(sf.language) IN (${langList})
          AND (${superPredicate})
        GROUP BY 1`,
    )
    .all(projectId) as { lang: string; c: number }[]

  for (const row of perLang) result.byLanguage[String(row.lang)] = Number(row.c || 0)
  result.scanned = perLang.reduce((a, b) => a + Number(b.c || 0), 0)
  if (result.scanned === 0) return result

  // `ss.owner_symbol_id IS NOT NULL` on BOTH ends: without it the equality can be satisfied by two
  // unrelated NULLs and the refusal would fire on rows it has no evidence about.
  const withdrawn = rawDb
    .prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = NULL,
              is_cross_file = 0,
              metadata = json_set(
                COALESCE(metadata, '{}'),
                '$.bindingPolicy', '${SUPER_SELF_BINDING_POLICY}',
                '$.reasonCode', 'super-call-cannot-name-the-calling-class',
                '$.priorTargetSymbolId', target_symbol_id
              )
        WHERE id IN (
          SELECT r.id ${baseFrom}
            AND ss.owner_symbol_id IS NOT NULL
            AND ts.owner_symbol_id IS NOT NULL
            AND ss.owner_symbol_id = ts.owner_symbol_id
        )`,
    )
    .run(projectId)

  result.withdrawn = Number((withdrawn as { changes?: number }).changes || 0)
  result.kept = result.scanned - result.withdrawn
  return result
}

// Entry-point guard: without it this module reads process.argv at import time and would
// process.exit(2) on a usage error, killing the indexer that imports it.
function isEntryPoint(): boolean {
  return typeof require !== "undefined" && typeof module !== "undefined" && require.main === module
}

if (isEntryPoint()) {
  // eslint-disable-next-line no-console
  console.error("applySuperSelfBindingRefusal is a module, not a CLI. Called from parallel-indexer.")
  process.exit(2)
}
