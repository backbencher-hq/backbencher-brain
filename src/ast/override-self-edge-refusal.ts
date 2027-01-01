/**
 * ANY LANGUAGE: an `overrides` edge can never name its own declaration.
 *
 * THE LANGUAGE FACT, and it is the same fact in every language this campaign indexes. An override
 * edge asserts "this member overrides that member". The member it names lives in an ANCESTOR of the
 * declaring type. A declaration cannot be its own ancestor, so `source_symbol_id = target_symbol_id`
 * is not a weak binding, not an imprecise one, and not an ambiguity to be resolved later — it is a
 * statement the language cannot make. There is no evidence that repairs it and no overload that
 * rescues it, which is what separates this rule from the defective-guard patterns the campaign has
 * been burned by: it refuses on impossibility, not on implausibility.
 *
 * WHY THE RESOLVER PRODUCES IT. `first-parent-guess` and the same-file name preference both take the
 * nearest declaration with a matching name. For an overriding member, the nearest same-name
 * declaration in the same file is, systematically, the override itself — the member being declared.
 * The failure is therefore total rather than random, which is why the measured shares are so high.
 *
 * MEASURED ACROSS THREE STORES (read-only, 2026-12-09):
 *
 *     java    overrides 20,180   resolved 20,180   self-edges 19,354  (95.9%)  <- refused, shipped
 *     kotlin  overrides  2,702   resolved  2,685   self-edges  2,685  (100%)   <- ENTIRE COLUMN
 *     scala   overrides    248   resolved    248   self-edges    154  (62.1%)
 *
 * Kotlin's overrides column is 100% impossible rows: every one of the 2,702 it publishes names itself.
 * That is the largest single defect the campaign has measured, and it needs no language knowledge to
 * remove — the rule is one column comparison.
 *
 * NOT EXTENDED TO `implements` OR `extends`, deliberately, and this was checked rather than assumed:
 *
 *     implements self-edges   java 0   kotlin 0   scala 0     -> nothing to refuse
 *     extends    self-edges   java 0   kotlin 0   scala 4     -> the 4 are NOT this defect
 *
 * A Scala `extends` self-edge is a SELF-TYPE ANNOTATION (`trait X { self: Y => … }`), which the
 * analyzer models as an inheritance edge when the self-type names the trait itself — a different
 * construct with different semantics, so refusing it here would be refusing something that is not
 * impossible. `implements` self-edges did not occur in any store, so there is no population to
 * justify the rule and no measurement that could falsify it. Both are left out rather than guessed at.
 *
 * IDEMPOTENT, and it preserves the evidence the java rebind pass needs: it records the SAME
 * `bindingPolicy` string java's guard uses, because `applyJavaOverrideDeclaringTypeRebind` selects its
 * population by that exact string and by nothing else. A portable guard that invented its own marker
 * would silently disarm the java rebind, turning a 45-row fix into a no-op with no error anywhere.
 */

/** The refusal marker. SHARED WITH `applyJavaOverrideDeclaringTypeRebind` — see the note above. */
export const OVERRIDE_SELF_EDGE_POLICY = "refused-override-self-edge"

export interface OverrideSelfEdgeResult {
  /** Self-target rows unbound. */
  withdrawn: number
  /** Resolved `overrides` rows examined, across the requested languages. */
  scanned: number
  /** Rows that named a DIFFERENT symbol and were left alone — the control arm. */
  crossSymbol: number
  /** Rows already carrying the refusal marker, i.e. a previous run's work. Counted, not re-withdrawn. */
  alreadyRefused: number
}

/**
 * Refuse self-referential `overrides` rows for one project, restricted to the given languages.
 *
 * `languages` is REQUIRED rather than defaulted: a caller that forgets it must not silently sweep a
 * language it never measured. Pass the languages whose stores were checked.
 */
export function applyOverrideSelfEdgeRefusal(
  rawDb: any,
  projectId: string,
  languages: readonly string[],
): OverrideSelfEdgeResult {
  const out: OverrideSelfEdgeResult = { withdrawn: 0, scanned: 0, crossSymbol: 0, alreadyRefused: 0 }
  if (languages.length === 0) return out

  const placeholders = languages.map(() => "?").join(",")
  /**
   * ── A ROW THAT NAMES ITS OWN DECLARATION SITE IS ALSO IMPOSSIBLE, AND AN ID TEST CANNOT SEE IT ──
   *
   * `source_symbol_id = target_symbol_id` catches the case where the analyzer wrote the SAME symbol
   * id at both ends. It does NOT catch the other spelling of the same impossibility: the SOURCE is
   * the enclosing declaration (a constructor, a class) while the TARGET sits on the SAME LINE the
   * source was recorded at. `AbstractQuery.kt:80` is `override fun arguments()` — the row names
   * `arguments:80`, which is the member being DECLARED, and its id differs from the enclosing
   * constructor's on line 13, so the ID comparison is false and the row survives.
   *
   * That is not a hypothetical: it is what 15 rows in the kotlin store now do, and they only became
   * visible once a store repair gave them a target at all. Before the repair they had no target and
   * the guard was not needed; after it, GAP 0 was WORSE than GAP 17, because 17 edges now assert
   * "this member overrides itself" and enter every consumer of the relation.
   *
   * SCOPED, NOT UNIVERSAL. The disjunct is applied only to languages where it was MEASURED to add
   * rows and nothing else — kotlin: 15 added, 0 overlap with ID self-edges; java: 0; scala: 0. A
   * language not listed keeps the pure ID test, so this cannot quietly widen the guard elsewhere.
   */
  // A PYTHON `overrides` row bound by `r2-bare-name-same-file` names the nearest same-named
  // declaration in the same file — which is the overriding member ITSELF (id self-edge, caught
  // by the ID test) or, where the analyzer recorded the SOURCE as the enclosing constructor,
  // the member on the row's own line (line self-edge, caught only by the disjunct). Measured
  // on requests (2026-12-31): 50 ID self-edges + 0 additional line/owner rows on the top-level
  // store, so python's blast radius is 0 beyond the ID test; it is listed here so the
  // line/owner spellings are covered for the same shape kotlin needed.
  const SAME_LINE_SELF_EDGE_LANGUAGES = new Set(["kotlin", "python"])
  const sameLineLangs = languages.filter((l) => SAME_LINE_SELF_EDGE_LANGUAGES.has(String(l).toLowerCase()))

  /**
   * THE SAME IMPOSSIBILITY, THREE SPELLINGS — and the test must be in the FLAG, not only the WHERE.
   *
   * A first version of this change put the disjunct in the WHERE and left `selfEdge` as the pure ID
   * comparison. That version was INERT: the extra rows were admitted by the WHERE, then the loop read
   * `selfEdge = 0` and counted them `crossSymbol` and skipped them. Measured on the live kotlin store
   * by calling the shipped function: `{"withdrawn":0,"scanned":15,"crossSymbol":15}` — 15 selected,
   * 0 withdrawn, store unchanged. **The flag and the selection must test the same predicate**, or the
   * guard silently does nothing while its WHERE looks right.
   *
   * The three spellings of "this row names its own declaration":
   *
   *   1. ID      r.source_symbol_id = r.target_symbol_id              (the original test)
   *   2. LINE    the target sits on the row's own line. The source is the ENCLOSING declaration (a
   *              constructor), so its id differs: `AbstractQuery.kt:80 override fun arguments()`
   *              binds `arguments:80` while the source symbol is the ctor on line 13.
   *   3. OWNER   the target is a member of the SAME owner as the source. `InsertStatement` binds
   *              `arguments:109`, a PROPERTY of its own class, while the row is
   *              `115: override fun arguments()` — an override bound to a property of its own class,
   *              wrong twice. This subsumes the line test (a member cannot override a sibling of its
   *              own owner) and catches the rows line drift hides.
   *
   * MEASURED blast radius, kotlin: id 0 · line 15 · owner 15 · union 16 · survivors 1. java: 0.
   * scala: 0. Scoped to the languages where it was measured, so it cannot widen elsewhere.
   */
  const ownerClause = sameLineLangs.length
    ? ` OR (f.language IN (${sameLineLangs.map(() => "?").join(",")})
           AND ( (r.line_number IS NOT NULL AND ts.line_start = r.line_number)
              OR (s.owner_symbol_id IS NOT NULL AND s.owner_symbol_id = ts.owner_symbol_id)
              OR (s.qualified_name IS NOT NULL AND ts.qualified_name IS NOT NULL
                  AND instr(ts.qualified_name, s.qualified_name || '.') = 1)
              OR (lower(s.symbol_type) = 'constructor' AND lower(ts.symbol_type) = 'property') ))`
    : ""

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              CASE WHEN r.source_symbol_id = r.target_symbol_id${ownerClause} THEN 1 ELSE 0 END AS selfEdge,
              CASE WHEN json_extract(r.metadata, '$.bindingPolicy') = ? THEN 1 ELSE 0 END AS already
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file f ON f.id = s.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'overrides'
          AND f.language IN (${placeholders})
          AND (r.source_symbol_id = r.target_symbol_id${ownerClause})`,
    )
    // ? order, in SQL text order: CASE ownerClause, policy, projectId, languages, WHERE ownerClause.
    .all(...sameLineLangs, OVERRIDE_SELF_EDGE_POLICY, projectId, ...languages, ...sameLineLangs) as {
    id: string
    selfEdge: number
    already: number
  }[]

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-override-self-edge',
              '$.reasonCode', 'an-override-edge-must-name-the-overridden-member-in-an-ancestor-and-this-row-named-its-own-declaration',
              '$.refusedOverrideDeclaringType', json_extract(COALESCE(metadata, '{}'), '$.declaringType'))
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    if (!r.selfEdge) { out.crossSymbol++; continue }
    if (r.already) { out.alreadyRefused++; continue }
    const info = unbind.run(r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) out.withdrawn++
  }
  return out
}
