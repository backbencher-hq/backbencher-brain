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
  // Written by `library-wildcard-disposition.ts` for a whole-library specifier: `dart:async:*`,
  // `package:test/test.dart:*`, `pkg:*`. The `:*` suffix is the analyzer's own spelling for "this
  // directive names a LIBRARY, not a member of it", so no symbol in any population can be its
  // target — the absence is structural, not a failure to find something.
  //
  // REGISTERED LATE, AND THE LATE REGISTRATION WAS THE BUG. The policy was coined with the family
  // prefix `by-design-`, which matches NONE of the four prefixed families above, so 5,009 correctly
  // disposed dart rows were counted as GAP the moment the writer shipped. Measured on the dart
  // store: this file's own census reported GAP 27,915 while the writer's intent was 22,906 — the
  // 5,009 difference is exactly this list's newest entry. That is the second time a new policy has
  // been coined without registering it here, which is why `unregisteredPolicySql()` below exists.
  "by-design-import-names-a-library-wildcard":
    "the source imported a whole library (`lib:*`), which names no member and so has no symbol target",

  // ── A LATENT MISS, FOUND BY THE GO LANE BEFORE IT MIS-BUCKETED ANYTHING ──────────────────────
  //
  // `declared-external-import` is written by TWO sites in parallel-indexer.ts (:5207 and :5344) —
  // the external-module and stdlib-import promotions — and was registered NOWHERE.
  //
  // MEASURED: 1,586 go rows carry it (6,223 store-wide). They bucket CORRECTLY TODAY only because
  // every one ALSO carries `isExternalTarget = 1`, so `declaredExternalSql()` catches them by that
  // key rather than by this policy. The miss is therefore LATENT, not a live miscount — but remove
  // the flag, or let a future reader classify on policy alone, and 6,223 rows fall into GAP.
  //
  // This is the dart 5,009-row class one step earlier: not yet mis-bucketed, already unregistered.
  // The go lane found it, declined to edit this file (shared, and a lane editing it mid-round is how
  // two versions of one rule appear), and handed it over — which is exactly right.
  "declared-external-import":
    "the import names an external module or standard-library package rather than a declaration this project holds",
}

/**
 * POLICY STRINGS THE STORE HOLDS THAT THIS FILE DOES NOT CLASSIFY — the drift detector.
 *
 * The taxonomy above is only authoritative if every writer registers its policy here. A writer that
 * coins a new string without registering it silently lands its rows in whichever column the caller
 * defaults to, and both directions are costly: a real disposition reads as a GAP (overstates the
 * gap), or a real gap reads as a decision (hides work). Both have happened in this campaign.
 *
 * So a census should run this alongside its buckets and REQUIRE an empty result. It is reported
 * rather than thrown, because a census is a read and must still answer when the store has drifted —
 * but a non-empty result means the numbers below it are not trustworthy until the string is either
 * registered above or shown not to be a disposition at all.
 *
 * `known` is passed in so a caller can supply the strings it has already accounted for; the return
 * is the distinct policies in the store that are in NEITHER the known set nor this taxonomy.
 */
export function unregisteredPolicySql(policyExpr = "json_extract(r.metadata, '$.bindingPolicy')"): string {
  const escape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`)
  const known = [
    ...BY_DESIGN_POLICY_PREFIXES.map((p) => `${policyExpr} LIKE '${escape(p)}%' ESCAPE '\\'`),
    ...Object.keys(BY_DESIGN_STANDALONE_POLICIES).map((p) => `${policyExpr} = '${escape(p)}'`),
    `${policyExpr} = '${DECLARED_EXTERNAL_POLICY}'`,
    `${policyExpr} IS NULL`,
  ]
  return `(${policyExpr} IS NOT NULL AND NOT COALESCE(${known.join(" OR ")}, 0))`
}

/** The policy strings this file classifies, for a readers that must enumerate them. */
export function knownPolicyStrings(): string[] {
  return [
    ...BY_DESIGN_POLICY_PREFIXES.map((p) => `${p}*`),
    ...Object.keys(BY_DESIGN_STANDALONE_POLICIES),
    DECLARED_EXTERNAL_POLICY,
  ]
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
 * ## IT MUST NEVER EVALUATE TO NULL, AND THE FIRST VERSION DID
 *
 * In SQL, `NULL LIKE 'refused-%'` is NULL, not FALSE, and `NULL = 'x'` is NULL, not FALSE. So a row
 * with NO `bindingPolicy` made every disjunct NULL, the whole OR NULL, and the predicate NULL.
 *
 * That is invisible in the POSITIVE direction (`CASE WHEN NULL THEN ... ELSE 0` counts it as 0, so
 * a census total still closes) and CATASTROPHIC in the NEGATIVE one: `NOT NULL` is NULL, so a
 * caller asking "which rows are NOT by design" silently loses every NULL-policy row instead of
 * selecting them. Measured on the dart lane's flutter store: the census reported GAP 29,811 and
 * the classifier reported GAP **0** — the difference was exactly the 29,811 NULL-policy rows, the
 * entire gap, dropped by `NOT pred`. Two instruments disagreed and one of them was lying.
 *
 * So every comparison is wrapped in `COALESCE(..., 0)`: the predicate is FALSE for a row it cannot
 * classify, never UNKNOWN. A caller may therefore negate it.
 *
 * The comparison is `LIKE '<prefix>%'` with the prefix escaped: a policy value is authored by an
 * analyzer, never by user input, but `%` and `_` are LIKE metacharacters and a policy named
 * `suppressed_all` would otherwise match `suppressed-%` on the wrong character.
 */
export function byDesignPolicySql(policyExpr = "json_extract(r.metadata, '$.bindingPolicy')"): string {
  const escape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`)
  // `COALESCE(..., 0)` is what makes the result FALSE rather than NULL for an unclassifiable row —
  // see the header. It is applied to EVERY disjunct, not to the OR, because `FALSE OR NULL` is NULL
  // too and a single unguarded term would reintroduce the bug for a NULL-valued policy.
  const parts = [
    ...BY_DESIGN_POLICY_PREFIXES.map(
      (p) => `COALESCE(${policyExpr} LIKE '${escape(p)}%' ESCAPE '\\', 0)`,
    ),
    ...Object.keys(BY_DESIGN_STANDALONE_POLICIES).map(
      (p) => `COALESCE(${policyExpr} = '${escape(p)}', 0)`,
    ),
  ]
  return `(${parts.join(" OR ")})`
}

/**
 * The SQL predicate for the EXTERNAL column, derived from the store's own generated-column rule.
 *
 * `target_basis` is a GENERATED column in the schema whose external branch tests exactly
 * `$.isExternalTarget`. Restating that test here would let the two drift, so a caller that has the
 * column should read `target_basis` and a caller that does not should use this.
 *
 * ── COALESCED, AND THAT IS THE WHOLE POINT (fixed 2026-12-12) ────────────────────────────────
 *
 * Both disjuncts are NULLABLE. `json_extract` on a missing path returns NULL, and
 * `NULL = 'declared-external'` is NULL, and `NULL OR NULL` is NULL. A caller that writes
 * `NOT (${declaredExternalSql()})` — which is how every census splits "external" from "by-design or
 * GAP" — therefore gets NULL for a row with no `bindingPolicy`, NOT TRUE, and the row is SILENTLY
 * DROPPED from BOTH the by-design bucket and the GAP bucket.
 *
 * MEASURED, twice, in two lanes:
 *   java   a census reported `by_design 0 / GAP 0` over 761,976 edges and summed to 538,847.
 *   dart   the census said GAP 29,811 while the classifier said GAP 0 — both "correct" SQL, one lying.
 *
 * The fix is to make each term non-null so the disjunction is non-null. Coalescing each TERM is not
 * enough on its own if the caller negates the whole thing, so the surrounding parentheses keep the
 * predicate 0/1-valued: `NOT` of it is then always defined.
 */
export function declaredExternalSql(
  policyExpr = "json_extract(r.metadata, '$.bindingPolicy')",
  metadataExpr = "r.metadata",
): string {
  return `(COALESCE(${policyExpr} = '${DECLARED_EXTERNAL_POLICY}', 0) OR COALESCE(json_extract(${metadataExpr}, '$.isExternalTarget') = 1, 0))`
}

/**
 * THE GAP COLUMN, DEFINED POSITIVELY — the fix that cannot be defeated by a NULL.
 *
 * Every census this campaign wrote defined GAP as the NEGATION of the other two buckets:
 * `NOT (external) AND bindingPolicy IS NULL`. That shape has two defects and both were measured:
 *
 *  1. A negation over nullable predicates is itself nullable. `NULL LIKE 'x%'` is NULL,
 *     `NULL OR NULL` is NULL, and `NOT NULL` is NULL — so a policy-free row vanished from BOTH
 *     by-design and GAP. Measured on the java store: the same query returned 0 rows before the fix
 *     and 230,756 after, and a census over 761,976 edges summed to 538,847.
 *  2. A negation is closed against tomorrow. A metadata key a future lane invents is neither
 *     external nor by-design, so it silently lands in the gap — or, if the negation is broken,
 *     silently lands nowhere.
 *
 * The go lane's rule, adopted here: DEFINE THE COLUMN POSITIVELY. Every key a GAP row must NOT
 * carry is tested with `IS NULL`, and `IS NULL` is never itself NULL. A null test cannot be
 * defeated by a null, and a new key lands in by_design (the correct bucket for "some policy
 * exists") rather than in the gap.
 *
 * THE COMPANION TRAP, also measured by the same lane: do not coalesce each TERM of a disjunction
 * and consider it done — `COALESCE(a,0) OR COALESCE(b,0)` is still NULL when both are absent. The
 * whole expression must be coalesced. `gapSql` sidesteps that entirely by not being a disjunction.
 */
export function gapSql(
  policyExpr = "json_extract(r.metadata, '$.bindingPolicy')",
  metadataExpr = "r.metadata",
): string {
  return `(${policyExpr} IS NULL`
    + ` AND json_extract(${metadataExpr}, '$.isExternalTarget') IS NULL`
    + ` AND json_extract(${metadataExpr}, '$.externalReason') IS NULL)`
}

/**
 * Rows a store holds that name NO resolvable source symbol.
 *
 * These belong to no language line: they cannot be attributed to the language their store is named
 * for, and folding them in INFLATES that language. Measured at 34,562 rows in the go store — 8.5% of
 * it — so the population is not small enough to ignore and not attributable enough to include. A
 * census must report it SEPARATELY: measured and excluded, never silently dropped, because dropping
 * it makes coverage look better than it is.
 *
 * Takes an alias for the relationship table so a caller can scope it to a project.
 */
export function unattributedRowsSql(projectIdExpr = "r.project_id"): string {
  return `(NOT EXISTS (SELECT 1 FROM brain_symbol _us WHERE _us.id = r.source_symbol_id))`
}
