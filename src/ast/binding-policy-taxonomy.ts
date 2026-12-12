/**
 * BINDING POLICY TAXONOMY — the ONE place that decides whether an unresolved row is a RESULT or a GAP.
 *
 * ## The defect this file closes
 *
 * The coverage contract is:
 *
 *     edges = resolved + declared_external + by_design + INTERNAL_UNRESOLVED
 *
 * and `INTERNAL_UNRESOLVED` is the only column that means "nobody has looked". A row counts as
 * `by_design` when the analyzer examined it and DECLINED to guess, with a named `bindingPolicy`.
 * That predicate was written out BY HAND in each census as a four-prefix list:
 *
 *     bindingPolicy LIKE 'refused-%' OR 'withdrawn-%' OR 'declined-%' OR 'suppressed-%'
 *
 * The list is incomplete, and each omission is a whole class of correct decisions counted as
 * failure. Measured on the dart lane's flutter store before this file existed:
 *
 *     `terminal-local-binding`  91,701 rows  ->  counted as GAP, every one a PROOF
 *
 * `terminal-local-binding` is written by `parallel-indexer.ts` (statement 2c-bis) on a row whose
 * `metadata.localBinding` is 1: the analyzer PROVED the name is bound in a local scope (a
 * parameter, a block `const`, a loop variable, a pattern binding). Such a name can never name a
 * project declaration, so leaving the target NULL is the CORRECT outcome. It carried the proof and
 * a `reasonCode` but no prefix the census recognised, so 75% of Dart's apparent gap was a label
 * mismatch rather than a resolution failure.
 *
 * This is not a Dart problem: any language whose analyzer emits a non-prefixed policy has the same
 * invisible row class. So the taxonomy lives here, in ONE place, and every census reads it.
 *
 * ## Why a PREFIX list is the wrong SHAPE, not just an incomplete one
 *
 * A prefix list makes the taxonomy open-ended and silently wrong the moment a new policy is coined.
 * There are two vocabularies in the store and they mean different things:
 *
 *   PREFIXED  `refused-<cause>` / `withdrawn-<cause>` / `declined-<cause>` / `suppressed-<cause>`
 *             — a family contract: the prefix is the CLAIM, the suffix names the cause.
 *   STANDALONE `terminal-local-binding`, `declared-external`
 *             — a complete claim in itself. These are RESULTS too; they were simply never spelled
 *             with a family prefix, and a LIKE 'withdrawn-%' test cannot see them.
 *
 * So the classifier accepts BOTH the prefixed families and the enumerated standalone claims, and
 * `declared-external` is kept OUT of the by-design set because it is its own column (the external
 * bucket) — counting it in both would double-count and break the contract's arithmetic.
 */

/**
 * The PREFIXED families. `withdrawn-` is exported from `member-owner-resolution.ts` as the one
 * prefix with a writer contract; the rest are grouped here so the family list has one owner.
 */
export const BY_DESIGN_POLICY_PREFIXES = [
  "refused-",
  "withdrawn-",
  "declined-",
  "suppressed-",
] as const

/**
 * STANDALONE policies that are a complete claim: the analyzer decided, and NULL is right.
 *
 * Each entry states what the row proves, because a reader of a census total must be able to tell
 * an earned decision from a label someone added to make a number move.
 */
export const BY_DESIGN_STANDALONE_POLICIES: Readonly<Record<string, string>> = {
  // Written by `parallel-indexer.ts` (statement 2c-bis) when `metadata.localBinding = 1`: the name
  // is bound in a LOCAL scope (parameter, block const, loop variable, pattern binding). No project
  // declaration can ever be its target, so the NULL target is the proof, not a failure.
  "terminal-local-binding":
    "the analyzer proved the name is bound in a local scope, which cannot name a project declaration",
  // A BROKEN-BUT-DECIDED binding: the analyzer bound the row and a later gate withdrew it with a
  // cause that is itself the claim. Listed so a writer that forgets the `withdrawn-` prefix still
  // lands in the right column instead of becoming an invisible gap.
  "owner-without-provable-member":
    "the owner was proved but declares no such member, so no declaration in the population can be the target",
}

/** The policy that is its OWN bucket (external), never by-design — see the header. */
export const DECLARED_EXTERNAL_POLICY = "declared-external"

/** Does this `bindingPolicy` value classify the row as a DECISION rather than a gap? */
export function isByDesignPolicy(policy: string | null | undefined): boolean {
  if (typeof policy !== "string" || policy.length === 0) return false
  if (policy === DECLARED_EXTERNAL_POLICY) return false
  if (Object.prototype.hasOwnProperty.call(BY_DESIGN_STANDALONE_POLICIES, policy)) return true
  return BY_DESIGN_POLICY_PREFIXES.some((p) => policy.startsWith(p))
}

/**
 * The SQL predicate over a `brain_relationship` row, as a string, built from the SAME lists.
 *
 * Two representations of one taxonomy is exactly how the hand-written prefix lists drifted apart,
 * so this function is the ONLY SQL spelling and it is derived from the arrays above rather than
 * retyped beside them. `policyExpr` lets a caller classify a different expression (a pre-extracted
 * column) without changing the taxonomy.
 *
 * The comparison is `LIKE '<prefix>%'` with the prefix escaped: a policy value is authored by an
 * analyzer, never by user input, but `%` and `_` are LIKE metacharacters and a policy named
 * `suppressed_all` would otherwise match `suppressed-%` on the wrong character.
 */
export function byDesignPolicySql(policyExpr = "json_extract(r.metadata, '$.bindingPolicy')"): string {
  const escape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`)
  const parts = [
    ...BY_DESIGN_POLICY_PREFIXES.map((p) => `${policyExpr} LIKE '${escape(p)}%' ESCAPE '\\'`),
    ...Object.keys(BY_DESIGN_STANDALONE_POLICIES).map((p) => `${policyExpr} = '${escape(p)}'`),
  ]
  return `(${parts.join(" OR ")})`
}

/**
 * The SQL predicate for the EXTERNAL column, derived from the store's own generated-column rule.
 *
 * `target_basis` is a GENERATED column in the schema whose external branch tests exactly
 * `$.isExternalTarget`. Restating that test here would let the two drift, so a caller that has the
 * column should read `target_basis` and a caller that does not should use this.
 */
export function declaredExternalSql(
  policyExpr = "json_extract(r.metadata, '$.bindingPolicy')",
  metadataExpr = "r.metadata",
): string {
  return `(${policyExpr} = '${DECLARED_EXTERNAL_POLICY}' OR json_extract(${metadataExpr}, '$.isExternalTarget') = 1)`
}
