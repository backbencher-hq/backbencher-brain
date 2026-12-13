/**
 * A PRODUCTION→TEST REFUSAL IS CORRECT; STOPPING AT IT IS INCOMPLETE.
 *
 * ## The finding this addresses
 *
 * `applyMultiLangTypeRefusals` withdraws any edge whose TARGET is a declaration in a test file,
 * because production code cannot depend on a test. That verdict is right about the BINDING. But it
 * refuses and stops, and on TypeScript it withdrew 38,936 rows in one pass.
 *
 * Asking the question the guard does not ask — *was there a better candidate?* — gives:
 *
 *     refused rows carrying a target name:        38,936
 *       exactly ONE production declaration exists ->  1,304  REBINDABLE
 *       MULTIPLE production declarations exist    -> 36,762  ambiguous, NOT touched here
 *       no production declaration                 ->    870  correctly refused
 *
 * and **796 of 865 distinct refused names have a production declaration somewhere in the project**.
 * `$clear`, `$reveal`, `map`, `keys` are each declared in production (`mainThreadDiagnostics.ts`,
 * `extHost.protocol.ts`) AND in a test file. The guard refused because the row's bound target
 * happened to be the test copy; the production copy existed and is the better answer.
 *
 * ## Why this is the campaign's own standard, not a new idea
 *
 * The kotlin, rust and java lanes each built a rebind pass for exactly this shape — a refusal that
 * is correct about the binding and incomplete about the outcome:
 *
 *     rust-field-vs-method-rebind      917 recovered of 1,177 refused
 *     kotlin-field-vs-method-rebind    303 recovered of 8,629 refused
 *     java-field-vs-method-rebind    1,483 rebound
 *                                      -----
 *                                      2,703 rows that a refusal alone would have discarded
 *
 * The header of the kotlin module states the rule: *"This runs BEFORE the refusal... Run the other
 * way round, the refusal withdraws the recoverable rows along with the unrecoverable ones."*
 *
 * ## The discriminator, measured rather than copied
 *
 * Each language's rebind settled on a different discriminator — Rust by signature, Java by owner,
 * Kotlin by single-signature. Here the measured discriminator is **uniqueness of the production
 * declaration by name**: 1,304 rows have exactly one, 36,762 have several and are left alone. A row
 * with two production candidates is not resolvable by name and rebinding it would be the arbitrary
 * pick this campaign exists to remove — so it stays refused, and its count is reported.
 *
 * ## Ordering
 *
 * This MUST run AFTER `applyMultiLangTypeRefusals`, not before: the refusal is what clears
 * `target_symbol_id` and writes the policy, and this pass only acts on rows that carry BOTH the
 * refusal policy AND a retained `target_external` name to resolve by. Running it first would see no
 * refused rows at all.
 *
 * IDEMPOTENT: a rebound row no longer carries the refusal policy with a null target.
 */

export interface ProductionToTestRebindResult {
  /** Refused rows carrying a target name, examined. */
  scanned: number
  /** Rows rebound to a unique production declaration. */
  rebound: number
  /** Rows left refused because several production declarations match. */
  keptAmbiguous: number
  /** Rows left refused because no production declaration matches. */
  keptNoCandidate: number
  /** Rows skipped: a policy other than the production→test refusal, or no name retained. */
  skipped: number
}

/** Distinct from the refusal policy: a rebound row is a RESULT, and a reader must see which. */
export const PRODUCTION_TO_TEST_REBIND_BASIS = "r2-test-name-resolved-to-unique-production-declaration"

const REFUSAL_POLICY = "refused-production-to-test-declaration"

/**
 * Rebind production→test refusals to an unambiguous production declaration of the same name.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 * @param languages language scope; empty means every language in the store. Scoping exists because
 *        a discriminator measured on one language's symbol shapes must not be assumed for another —
 *        the same rule that made the kotlin `owner` tier resolve 0 rows while it settled 984 in Java.
 */
export function applyProductionToTestRebind(
  rawDb: any,
  projectId: string,
  languages: readonly string[] = [],
): ProductionToTestRebindResult {
  const out: ProductionToTestRebindResult = {
    scanned: 0, rebound: 0, keptAmbiguous: 0, keptNoCandidate: 0, skipped: 0,
  }

  const langFilter = languages.length > 0
    ? `AND lower(COALESCE(sf.language, '')) IN (${languages.map(() => "?").join(",")})`
    : ""

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name, r.relationship_type AS kind,
              sf.relative_path AS srcPath
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND json_extract(r.metadata, '$.bindingPolicy') = ?
          AND r.target_symbol_id IS NULL
          AND r.target_external IS NOT NULL
          AND LENGTH(r.target_external) > 0
          ${langFilter}`,
    )
    .all(projectId, REFUSAL_POLICY, ...(languages.length > 0 ? [...languages] : [])) as Array<{
    id: string; name: string; kind: string; srcPath: string
  }>

  /**
   * Production declarations by NAME, counted once. `is_test_file` is the store's own flag, set by the
   * indexer; a file it has not classified is treated as production, which is the DEFAULT the indexer
   * itself uses and therefore the only consistent reading.
   */
  const prodCount = rawDb.prepare(
    `SELECT COUNT(*) AS n FROM brain_symbol s
       JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND s.name = ? AND COALESCE(f.is_test_file, 0) = 0`,
  )
  const prodOne = rawDb.prepare(
    `SELECT s.id AS id FROM brain_symbol s
       JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND s.name = ? AND COALESCE(f.is_test_file, 0) = 0
      LIMIT 1`,
  )

  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', NULL,
              '$.bindingBasis', ?,
              '$.reboundFrom', ?,
              '$.reboundReason', 'the refused target was a test declaration and exactly one production declaration of the same name exists in the project')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const name = String(r.name)
    const n = Number((prodCount.get(projectId, name) as any)?.n ?? 0)
    if (n === 0) { out.keptNoCandidate++; continue }
    if (n > 1) { out.keptAmbiguous++; continue }
    const cand = prodOne.get(projectId, name) as any
    if (!cand?.id) { out.keptNoCandidate++; continue }
    const ok = rebind.run(cand.id, PRODUCTION_TO_TEST_REBIND_BASIS, REFUSAL_POLICY, r.id, projectId)
    if (Number(ok?.changes ?? 0) > 0) out.rebound++
    else out.skipped++
  }

  return out
}


/** The policy written when a row's bound target lives in a non-code language. */
const NON_CODE_POLICY = "refused-non-code-target-language"

export interface NonCodeTargetRebindResult {
  scanned: number
  rebound: number
  keptAmbiguous: number
  keptNoCandidate: number
}

/** Distinct basis, so a reader can tell which refusal produced this binding. */
export const NON_CODE_TARGET_REBIND_BASIS = "r2-doc-name-resolved-to-unique-code-declaration"

/**
 * REBIND a `refused-non-code-target-language` row onto the CODE declaration of the same name.
 *
 * ## The defect this completes
 *
 * That guard withdraws a row when the row's BOUND target is declared in a non-code language (html,
 * markdown, json, yaml, …). The premise is sound — a spelling that appears only in a doc page is not
 * what a call means — but the guard refuses and STOPS, and the binder's mistake was picking the doc
 * symbol, not the existence of the edge.
 *
 * MEASURED on the kotlin store, after the r1 fix surfaced this population:
 *
 *     names declared in BOTH kotlin and a doc language:          213
 *     names declared ONLY in a doc language (correct refusal):    17
 *     names declared ONLY in kotlin (wrong to refuse):             0
 *
 * `where`, `insert`, `append`, `integer`, `count`, `varchar` are SQL-builder methods in
 * `exposed-core`; the binder picked the HTML API-doc page that shares the spelling.
 *
 * This is the SAME shape as the production→test pass above, and the same discriminator settles it:
 * uniqueness of the declaration among CODE symbols. Ambiguous names stay refused and are counted.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 * @param languages language scope; empty means every language in the store
 */
export function applyNonCodeTargetRebind(
  rawDb: any,
  projectId: string,
  languages: readonly string[] = [],
): NonCodeTargetRebindResult {
  const out: NonCodeTargetRebindResult = { scanned: 0, rebound: 0, keptAmbiguous: 0, keptNoCandidate: 0 }

  const langFilter = languages.length > 0
    ? `AND lower(COALESCE(sf.language, '')) IN (${languages.map(() => "?").join(",")})`
    : ""

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND json_extract(r.metadata, '$.bindingPolicy') = ?
          AND r.target_symbol_id IS NULL
          AND r.target_external IS NOT NULL
          AND LENGTH(r.target_external) > 0
          ${langFilter}`,
    )
    .all(projectId, NON_CODE_POLICY, ...(languages.length > 0 ? [...languages] : [])) as Array<{
    id: string; name: string
  }>

  /**
   * Candidates restricted to CODE languages. A doc-language declaration can never be the answer
   * here — choosing one is precisely the binding this refusal exists to reject.
   */
  const CODE = `('typescript','tsx','javascript','jsx','java','kotlin','swift','go','rust','ruby','python','c','h','cpp','hpp','cc','csharp','elixir','dart','r','scala','php','lua','zig','nim','julia','clojure','groovy','perl','objective-c','matlab','fortran','haskell','ocaml','erlang')`
  const countStmt = rawDb.prepare(
    `SELECT COUNT(*) AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND s.name = ? AND lower(COALESCE(f.language,'')) IN ${CODE}`,
  )
  const oneStmt = rawDb.prepare(
    `SELECT s.id AS id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND s.name = ? AND lower(COALESCE(f.language,'')) IN ${CODE} LIMIT 1`,
  )
  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', NULL,
              '$.bindingBasis', ?,
              '$.reboundFrom', ?,
              '$.reboundReason', 'the refused target was a non-code (documentation) declaration and exactly one code declaration of the same name exists')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const name = String(r.name)
    const n = Number((countStmt.get(projectId, name) as any)?.n ?? 0)
    if (n === 0) { out.keptNoCandidate++; continue }
    if (n > 1) { out.keptAmbiguous++; continue }
    const cand = oneStmt.get(projectId, name) as any
    if (!cand?.id) { out.keptNoCandidate++; continue }
    const ok = rebind.run(cand.id, NON_CODE_TARGET_REBIND_BASIS, NON_CODE_POLICY, r.id, projectId)
    if (Number(ok?.changes ?? 0) > 0) out.rebound++
  }
  return out
}
