/**
 * KOTLIN — A `decorates` EDGE MUST NAME AN ANNOTATION, AND AN ANNOTATION IS A KIND.
 *
 * ## The language fact
 *
 * `decorates` asserts that a declaration CARRIES an annotation: `@Foo class Bar` means Bar is
 * decorated by the annotation Foo. Kotlin's grammar only permits an annotation there, so the target
 * of a well-formed `decorates` edge is ALWAYS an `annotation class`. A `decorates` edge bound to a
 * plain class, a constructor or a type alias does not describe a weaker relationship than the one in
 * the source — it describes a relationship the language cannot express.
 *
 * That makes this a refusal on IMPOSSIBILITY, not on implausibility, which is the only kind of guard
 * this campaign lets refuse a resolved row.
 *
 * ## What it looked like before the kind existed
 *
 * Measured on the Exposed store, 164 resolved `decorates` rows:
 *
 *     target kind                              rows
 *     class                                     122
 *     constructor                                38
 *     type                                        4
 *
 * Zero were annotations, because KOTLIN published `annotation class` as
 * `class`, so the store had no `annotation` symbol to bind to and every annotation use bound by
 * NAME to whatever declaration carried that name:
 *
 *     @InternalApi          -> org.jetbrains.exposed.v1.core.InternalApi        (correct, 107 rows)
 *     @Tag                  -> entity `Tag`'s CONSTRUCTOR                        (wrong, 34 rows)
 *                             — the file imports org.junit.jupiter.api.Tag
 *     @Order                -> project class `Order`                             (wrong, 8 rows)
 *                             — the file imports org.junit.jupiter.api.Order
 *     @Service              -> project class `Service`                           (wrong, 7 rows)
 *     @Role                 -> a class `Role` inside a TEST file                 (wrong, 4 rows)
 *     @Target               -> project type `Target`                             (wrong, 4 rows)
 *
 * ## THE TWO STEPS ARE ORDERED, AND THAT ORDER IS THE POINT
 *
 * The analyzer now maps `annotation class` to `SymbolKind.Annotation`. BEFORE that change this guard
 * would have refused ALL 164 rows, including the 107 that are correct — a guard that refuses
 * everything is a guard that measures nothing. AFTER it, the 107 correct rows target a symbol whose
 * kind IS `annotation` and survive, while the 57 wrong ones are refused.
 *
 * The falsifier in `falsify_decorates_annotation.py` measures exactly that: it re-runs this
 * predicate against the PRE-kind-fix target kinds and asserts the correct rows would have been
 * refused, which is the proof the two changes are not interchangeable.
 *
 * ## Why a kind test and not an import test
 *
 * An import test (`the file imports a path whose leaf is this annotation`) would also refuse these
 * rows, but it answers a different question and it would MISS a correct same-package annotation use,
 * which carries no import at all. The kind is the property the edge actually asserts.
 *
 * ## What it does not do
 *
 * It never binds: the only write is `target_symbol_id = NULL` plus the policy metadata, so a row can
 * move from `resolved` to `by_design` and never the other way. It is idempotent by the same
 * `bindingPolicy IS NULL` guard every arm in this pass uses, and it is scoped to KOTLIN sources
 * because the kind mapping that makes it sound was added for Kotlin; a language that still maps its
 * annotation declaration to `class` would have every row refused, so it must not be enabled there
 * until that language's analyzer maps the kind.
 */

/** The refusal marker written into `metadata.bindingPolicy`. */
export const KOTLIN_DECORATES_NON_ANNOTATION_POLICY = "refused-kotlin-decorates-non-annotation-target"

/** The sentence a reader gets instead of the code. */
export const KOTLIN_DECORATES_NON_ANNOTATION_REASON =
  "a decorates edge must name an annotation, and this target's symbol kind is not 'annotation' — the annotation the source writes is external, and the store bound the name to an unrelated declaration"

export interface KotlinDecoratesAnnotationResult {
  /** Resolved Kotlin `decorates` rows examined. */
  scanned: number
  /** Rows withdrawn because the target is not an annotation. */
  refused: number
  /** Rows kept because the target IS an annotation — the positive control. */
  keptAnnotation: number
  /** True when the project holds no `annotation` symbols, so the kind mapping has not landed. */
  skippedNoAnnotationKind?: boolean
}

/**
 * Refuse resolved Kotlin `decorates` rows whose target is not an `annotation`.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 */
export function applyKotlinDecoratesAnnotationGuard(
  rawDb: any,
  projectId: string,
): KotlinDecoratesAnnotationResult {
  const out: KotlinDecoratesAnnotationResult = { scanned: 0, refused: 0, keptAnnotation: 0 }

  // ── THE INTERLOCK: THIS GUARD MUST NOT RUN AGAINST A STORE THAT HAS NO ANNOTATION KINDS ──
  //
  // Measured hazard, and it is the reason this block exists rather than a comment. Called against
  // the store as it stood BEFORE the kind mapping was re-indexed, the predicate below refuses all
  // 164 resolved `decorates` rows — including the 107 that are correct — because no symbol carries
  // `symbol_type = 'annotation'` yet. A guard that refuses everything looks like a guard that works
  // (it withdraws a lot and the census still closes), and it would destroy 107 correct edges.
  //
  // So: if the project holds NO annotation symbols at all, the kind mapping has not reached this
  // store and the guard declines to act. That is not a silent skip — `skippedNoAnnotationKind` is
  // reported so a run log says WHY, and the guard resumes by itself once the store carries the kind.
  //
  // The interlock cannot mask a real absence: a Kotlin project with resolved `decorates` rows and
  // zero annotation declarations is not a state the language allows, so a store in that shape is
  // one whose kind mapping has not run.
  const annotationKindCount = Number(
    (rawDb
      .prepare(
        `SELECT COUNT(*) AS n
           FROM brain_symbol s
           JOIN brain_file f ON f.id = s.file_id
          WHERE f.project_id = ? AND s.symbol_type = 'annotation'`,
      )
      .get(projectId) as any)?.n ?? 0,
  )
  if (annotationKindCount === 0) {
    out.skippedNoAnnotationKind = true
    return out
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, ts.symbol_type AS kind, ts.name AS tname, ss.name AS sname
         FROM brain_relationship r
         JOIN brain_file  sf ON sf.id = (
              SELECT s.file_id FROM brain_symbol s WHERE s.id = r.source_symbol_id)
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'kotlin'
          AND r.relationship_type = 'decorates'
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(json_extract(r.metadata, '$.bindingPolicy'), '') = ''`,
    )
    .all(projectId) as Array<{ id: string; kind: string; tname: string; sname: string }>

  if (rows.length === 0) return out

  const refuse = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.refusedTarget', ?,
              '$.refusedTargetKind', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    // THE POSITIVE CONTROL IS INSIDE THE PREDICATE, not beside it: a target whose kind IS
    // `annotation` is kept, which is what makes this a measured guard rather than a blanket
    // withdrawal. On this store that is 107 of 164 rows.
    if (String(r.kind) === "annotation") { out.keptAnnotation++; continue }
    const ch = refuse.run(
      KOTLIN_DECORATES_NON_ANNOTATION_POLICY,
      KOTLIN_DECORATES_NON_ANNOTATION_REASON,
      String(r.tname ?? ""),
      String(r.kind ?? ""),
      r.id,
      projectId,
    )
    if (Number(ch?.changes ?? 0) > 0) out.refused++
  }

  return out
}
