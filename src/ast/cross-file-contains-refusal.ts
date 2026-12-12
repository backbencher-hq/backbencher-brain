/**
 * A `contains` EDGE CANNOT CROSS A FILE BOUNDARY — in any language, in this schema.
 *
 * ## The language fact
 *
 * `contains` asserts LEXICAL ENCLOSURE: the target declaration is written inside the source
 * declaration's body. Lexical enclosure is a property of one file's text. Two declarations in two
 * different files are not nested in one another, whatever their names are — a class in `a/Foo.kt`
 * cannot physically contain a member of `b/Foo.kt`.
 *
 * So a cross-file `contains` row is not a weak binding, an imprecise one, or an ambiguity to be
 * resolved later. It is a relationship the language cannot express. There is no evidence that
 * repairs it and no overload that rescues it, which is what separates this rule from the heuristic
 * guards this campaign has been burned by: it refuses on IMPOSSIBILITY, not on implausibility.
 *
 * ## What actually produces these rows
 *
 * The resolver takes the nearest declaration with a matching name, and a corpus that carries the
 * same declaration twice — a vendored copy, a parallel source tree, a snippet directory — gives it
 * two candidates with one name. It joins the copies.
 *
 * Measured examples from the stores:
 *
 *     kotlin  exposed-dao/…/dao/CompositeEntity.kt CompositeEntity
 *               contains -> exposed-dao-r2dbc/…/dao/r2dbc/CompositeEntity.kt CompositeEntity
 *     kotlin  documentation-website/…/snippets/…/Task.kt Task
 *               contains -> exposed-dao-r2dbc-tests/…/ViaTest.kt Task
 *     java    guava/src/…/Sets.java containsAll
 *               contains -> guava/src/…/AbstractMapBasedMultimap.java containsAll
 *     java    guava/src/…/AbstractTable.java transform
 *               contains -> guava-testlib/…/MapTestBuilderTest.java transform
 *
 * Every one is a same-name collision between parallel declarations, and the last two are also
 * production -> test-file bindings.
 *
 * ## Measured population, by language (cross-file `contains` rows, all of them RESOLVED)
 *
 *     kotlin  1,370     java  271     c  2     typescript  0     go  0
 *
 * Kotlin's 1,370 is 6.4% of its 21,368 resolved `contains` rows — a sixth of the kind's resolved
 * column — and every one of them sits inside the coverage figure that language reports.
 *
 * ## Why this refuses rather than rebinds
 *
 * A same-file twin may exist (357 source files are involved on Kotlin), and a rebind would recover
 * some rows. It is NOT done here, deliberately: the row's target was chosen by qualified name
 * across the whole project, so "the same-file twin" is a SECOND guess about which copy was meant,
 * and this campaign has already measured what a second guess costs. A refused row is a row no
 * consumer trusts; a rebound row is a claim. The honest first step is to stop asserting the
 * impossible one and let a lane measure the twin-rebind separately, with its own falsifier.
 *
 * ## Idempotent and additive
 *
 * It only ever clears `target_symbol_id` on rows that are currently bound, and it writes a named
 * policy so the row is a DECISION rather than a gap. A second run withdraws 0.
 */

export interface CrossFileContainsResult {
  /** Rows examined: bound `contains` rows whose source and target files differ. */
  scanned: number
  /** Rows withdrawn. */
  withdrawn: number
  /** Rows skipped because a policy already decided them. */
  alreadyDecided: number
}

/** The refusal marker. Names the impossibility, not a guess. */
export const CROSS_FILE_CONTAINS_POLICY = "refused-cross-file-contains"

export function applyCrossFileContainsRefusal(
  rawDb: any,
  projectId: string,
): CrossFileContainsResult {
  const out: CrossFileContainsResult = { scanned: 0, withdrawn: 0, alreadyDecided: 0 }

  /**
   * `contains` is language-agnostic in this schema — the same row shape is emitted for every
   * language and the same argument holds for all of them — so unlike the C-family module this pass
   * needs no per-language gating. The fact is about lexical enclosure, not about a keyword.
   *
   * The source file is read through `brain_symbol.file_id` for the SOURCE end and likewise for the
   * target, and the two ids are compared. A row with no resolvable source symbol is left alone:
   * this pass refuses rows whose two ends are demonstrably in different files, and a row with a
   * missing end is a different defect.
   */
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              CASE WHEN json_extract(r.metadata, '$.bindingPolicy') IS NOT NULL THEN 1 ELSE 0 END AS already
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
         JOIN brain_file   tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'contains'
          AND r.target_symbol_id IS NOT NULL
          AND sf.id <> tf.id`,
    )
    .all(projectId) as Array<{ id: string; already: number }>

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 1,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', 'a-containment-edge-asserts-lexical-enclosure-and-two-declarations-in-different-files-cannot-be-nested',
              '$.refusedCrossFileContains', 1)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    if (r.already) { out.alreadyDecided++; continue }
    const info = unbind.run(CROSS_FILE_CONTAINS_POLICY, r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) out.withdrawn++
  }

  return out
}
