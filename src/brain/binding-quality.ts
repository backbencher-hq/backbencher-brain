/**
 * EN-4 — `binding_quality`: one derived column that answers "how strong is this binding?"
 *
 * THE DEFECT THIS CLOSES. `brain_relationship.confidence` is authored by the ANALYZERS as an
 * edge-role literal — 235 sites in `src/ast/real-*.ts`, 104 of them exactly `0.9` — and
 * `parallel-indexer.ts` inserts it verbatim. It answers "what kind of edge is this", NOT "how sure
 * are we that the target is the right declaration". The two readers that answer the second question
 * (`rich_hover.ts`, `navigation.ts`) had no better column to sort on, so both did this:
 *
 *     ORDER BY r.confidence DESC,
 *              CASE COALESCE(json_extract(r.metadata, '$.bindingBasis'), '')
 *                WHEN 'import-path' THEN 0
 *                ...
 *              END
 *
 * The decisive measurement that proves `confidence` is not a binding score: `r1-qualified-name` —
 * the STRONGEST strategy — appears at 0.8 x45 / 0.9 x136 / 1.0 x35, while `r2-bare-name-same-file`
 * — a WEAKER one — sits at 0.8 x557 / 0.9 x10,209 / 1.0 x35. A stronger strategy scores LOWER. The
 * column is orthogonal to binding strength.
 *
 * WHAT WAS ALREADY FIXED, AND WHAT WAS NOT. The tiebreak above was extended to enumerate every basis
 * this campaign creates (six of them had been falling into `ELSE`, sharing a key with the empty
 * basis — measured 93.8% of clojure's, 91.1% of solidity's and 69.4% of requests' `0.9` rows). And
 * resolution now stamps a basis on every resolved row instead of 50% of them. BUT the ORDER still
 * puts `r.confidence` FIRST, so the tiebreak does all the work and the primary key is a constant.
 * And the CASE was written out TWICE, in two files, by hand — a table duplicated in two places is
 * one table that will diverge, and it already had (the readers disagreed on the ELSE key).
 *
 * WHAT THIS FILE DOES. One place that says the tier, and one generated column that carries it, so a
 * reader can `ORDER BY binding_quality` and mean it.
 *
 * WHY A GENERATED VIRTUAL COLUMN AND NOT A WRITTEN ONE. The precedent is `target_basis` in
 * `schema-ddl.ts:958`, and the reasoning is the same: a written column must be updated by every one
 * of the resolution sites (three now, more later) and by any future one that forgets, which is
 * exactly the bug shape that cost this campaign four reindexes. A generated column cannot go stale
 * and cannot be forgotten, because SQLite derives it on read from `metadata.bindingBasis` — the one
 * field resolution already maintains.
 *
 * THE SCALE IS DELIBERATELY MONOTONIC AND NON-OVERLAPPING. Lower is stronger. The gaps are 10 so a
 * tier can be inserted between two existing ones without renumbering — renumbering a published
 * ordering would silently reinterpret every stored rank.
 */

/**
 * Tier of a binding basis. **LOWER IS STRONGER.** `0` would mean "proven by a compiler", which no
 * strategy currently achieves; `90+` means the resolver guessed.
 *
 * Every key here must be a basis a real store actually contains. `verify-en4-keys.mts` fails when
 * two tiers share a key — the check exists because the first attempt at this table gave several
 * bases the same tier, which makes the ordering meaningless for exactly the rows it was written for.
 */
export const BINDING_QUALITY_TIERS: Readonly<Record<string, number>> = {
  // ── PROVEN: the target is fixed by a structure that admits no alternative ──────────────────
  "import-path": 10,
  "include-graph": 20,
  "markdown-file-identity": 30,

  // ── RESOLVED BY IDENTITY, not by name: an exact qualified-name match cannot be a collision ──
  "r1-qualified-name": 40,
  "eager-target-lookup": 45,

  // ── RESOLVED BY A RANKED MODEL (i13): stronger than raw same-file proximity ─────────────────
  "i13-ranked": 50,

  // ── RESOLVED BY OWNERSHIP: the target is a member of the source's own owner ─────────────────
  "owner-member": 60,
  "solidity-member-field-rebind": 65,
  "strict-absent-restored-r2": 70,

  // ── RESOLVED BY FILE PROXIMITY + NAME: the shapes that produce most wrong bindings ──────────
  "js-same-file-declaration": 80,
  "r2-bare-name-same-file": 85,
  "r2-bare-name": 100,

  // ── SUFFIX / GLOBAL NAME MATCH: weakest name-only strategies ───────────────────────────────
  "r3-suffix-own": 110,
  "r3-suffix-global": 120,
  "ambiguous-name-only": 130,

  // ── STRUCTURAL CONTAINMENT: neither a name guess nor a proof. Both ends are declarations taken
  // from the symbol loop, so the edge itself is sound; the tier sits below the name guesses only
  // because a `contains` row says nothing about RESOLUTION quality — it was never at risk.
  "contains-eager": 150,
  "contains-structural": 155,
  "structural-declared-both-ends": 160,
}

/** The tier for a basis, and the fallback for one nobody has classified yet. */
export const BINDING_QUALITY_UNKNOWN = 200

/**
 * The SQL expression that maps `metadata.bindingBasis` to a tier.
 *
 * Built from the table above rather than typed twice, so the column and the TypeScript constant can
 * never disagree. A basis absent from the table gets `BINDING_QUALITY_UNKNOWN` and therefore sorts
 * LAST — the safe direction: an unclassified strategy is not assumed to be strong.
 */
export function bindingQualitySql(metaExpr = "metadata"): string {
  const whens = Object.entries(BINDING_QUALITY_TIERS)
    .sort((a, b) => a[1] - b[1])
    .map(([basis, tier]) => `      WHEN '${basis}' THEN ${tier}`)
    .join("\n")
  return `CASE json_extract(${metaExpr}, '$.bindingBasis')\n${whens}\n      ELSE ${BINDING_QUALITY_UNKNOWN}\n    END`
}

/**
 * A sane ORDER BY for a relationship query: binding quality first, then `confidence` only as a
 * late tiebreak, then the row id for determinism.
 *
 * **This is the whole point of EN-4.** The old order was `confidence DESC` FIRST, which is a sort on
 * a near-constant; quality was a tiebreak that only mattered among rows that already tied. Here the
 * derived column leads and `confidence` cannot reorder anything stronger with a larger literal.
 */
export const BINDING_QUALITY_ORDER_BY = `binding_quality ASC, r.confidence DESC, r.id`
