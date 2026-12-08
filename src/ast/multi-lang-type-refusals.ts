/**
 * TWO TYPE-LEVEL REFUSALS FOR SMALL LANGUAGES: an instantiation cannot name a VALUE, and a
 * production edge cannot name a TEST declaration.
 *
 * Both are language facts rather than heuristics, so a row each refuses cannot be correct. Both
 * predicates were measured by the small-languages lane on its own stores before this module
 * existed, and both are simulated-exact:
 *
 *   refused-instantiation-of-value      scala   20 rows (class 156 / module 25 / interface 16 /
 *                                                type 11 all left bound)
 *   refused-production-to-test-declaration  R  572 rows (142 test -> production left bound)
 *
 * WHY NEITHER LIVES IN ITS ANALYZER, which is what the lane established and why it refused to
 * ship them that way:
 *
 *   - The scala predicate needs the TARGET's symbol kind, which an analyzer emitting one file at
 *     a time cannot see. The lane built the marker, re-indexed, and measured that it moved ZERO
 *     bindings - so it reverted rather than ship a no-op dressed as a fix.
 *   - The R predicate needs `is_test_file`, which lives on `brain_file` rows the analyzer never
 *     sees. Re-deriving the shared classifier here would recreate the duplication that
 *     `test-classification.ts` explicitly warns about, so this module imports it instead.
 *
 * RUST IS DELIBERATELY EXCLUDED from the instantiation rule. A Rust enum-variant construction
 * (`Match::new(..)`) binds an enum MEMBER, and refusing every non-class target would withdraw 40
 * legitimate bindings. The lane checked this before proposing the rule and the check is why the
 * rule is scoped to scala.
 */

import { isTestFileCandidate } from "./test-classification"

export interface MultiLangTypeRefusalResult {
  instantiationOfValue: number
  productionToTest: number
  withdrawn: number
  scanned: number
}

/** Kinds an `instantiates` edge may legitimately name. Anything else is not constructible. */
const CONSTRUCTIBLE_KINDS = ["class", "interface", "type", "module", "struct", "enum", "trait", "object"]

export function applyMultiLangTypeRefusals(rawDb: any, projectId: string): MultiLangTypeRefusalResult {
  const out: MultiLangTypeRefusalResult = {
    instantiationOfValue: 0,
    productionToTest: 0,
    withdrawn: 0,
    scanned: 0,
  }

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.refusedTarget', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  // ── 1. AN `instantiates` EDGE CANNOT NAME A VALUE (scala only) ──────────────────────────────
  //
  // `Swagger.scala:346` is `val File = Value("file")` - a VALUE. A row binding an instantiation
  // to it asserts that a value is constructible, which it is not. Confirmed at source.
  const instRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_symbol_id AS tid, ts.symbol_type AS kind
         FROM brain_relationship r
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'instantiates'
          AND r.target_symbol_id IS NOT NULL
          AND lower(COALESCE(tf.language, '')) = 'scala'`,
    )
    .all(projectId) as Array<{ id: string; tid: string; kind: string }>

  for (const r of instRows) {
    out.scanned++
    if (CONSTRUCTIBLE_KINDS.includes(String(r.kind ?? "").toLowerCase())) continue
    unbind.run(
      "refused-instantiation-of-value",
      "an-instantiation-asserts-the-target-is-constructible-and-a-value-is-not",
      r.tid,
      r.id,
      projectId,
    )
    out.instantiationOfValue++
    out.withdrawn++
  }

  // ── 2. A PRODUCTION EDGE CANNOT NAME A TEST DECLARATION ────────────────────────────────────
  //
  // `cbind.R:3` binds `c` to `tests/testthat/...`. A production file calling into a test file is
  // backwards: the test depends on production, never the reverse. The direction is what makes
  // this an invariant - test -> production edges are ordinary and stay bound (142 of them here).
  //
  // `is_test_file` is read from `brain_file` where the indexer stores it, but the classifier is
  // consulted as well: a store can predate the column, and a path that clearly is a test file
  // must still count. Either source saying "test" is enough, because the refusal only needs to
  // establish that the target is a test declaration.
  const fileRows = rawDb
    .prepare(
      `SELECT id, relative_path AS p, COALESCE(language, '') AS lang, COALESCE(is_test_file, 0) AS itf
         FROM brain_file WHERE project_id = ?`,
    )
    .all(projectId) as Array<{ id: string; p: string; lang: string; itf: number }>

  const isTestFile = new Map<string, boolean>()
  for (const f of fileRows) {
    isTestFile.set(String(f.id), Number(f.itf) === 1 || isTestFileCandidate(String(f.p), String(f.lang)))
  }

  const prodRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_symbol_id AS tid,
              ss.file_id AS srcFile, ts.file_id AS tgtFile
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND r.source_symbol_id IS NOT NULL
          AND r.relationship_type IN ('calls','uses','references','instantiates','imports','exports','extends','implements','overrides')`,
    )
    .all(projectId) as Array<{ id: string; tid: string; srcFile: string; tgtFile: string }>

  for (const r of prodRows) {
    out.scanned++
    const targetIsTest = isTestFile.get(String(r.tgtFile)) === true
    if (!targetIsTest) continue
    // the direction is the invariant: production -> test is refused, test -> production is not
    if (isTestFile.get(String(r.srcFile)) === true) continue
    unbind.run(
      "refused-production-to-test-declaration",
      "production-code-cannot-depend-on-a-test-declaration-the-dependency-runs-the-other-way",
      r.tid,
      r.id,
      projectId,
    )
    out.productionToTest++
    out.withdrawn++
  }

  return out
}
