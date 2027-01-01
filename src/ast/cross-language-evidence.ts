// ─────────────────────────────────────────────────────────────────────────────
// Cross-language EVIDENCE. The restricted, evidence-backed replacement for the
// name-collision stamp, and the ONE writer of `is_cross_language` /
// `bridge_mechanism`.
//
// THE DEFECT THIS EXISTS FOR (ledger C2, C3, I1, I2, I3, I4, I5).
//
// `resolveRelationships()` ended with an UPGRADE-ONLY stamp:
//
//   UPDATE brain_relationship
//      SET is_cross_language = CASE WHEN <two endpoint files have different
//                                   language labels> THEN 1 ELSE ... END,
//          bridge_mechanism = COALESCE(bridge_mechanism,
//                                      CASE WHEN <same> THEN 'name-resolution' END)
//
// The only evidence in that predicate is "the two files are in different
// languages". Measured by replaying it on this repository's own index, it flags
// 52,023 of 1,577,443 edges, and the population is dominated by name collisions
// with no bridge in them at all: TS->JS `join` 12,581 (`Array.join`), `add`
// 3,867, `writeFileSync` 1,489, `now` 1,270 — every one a Node stdlib call
// matched by NAME to an unrelated `.cjs` script's symbol, because the `.cjs`
// script happens to declare a `function join(...)`. TS->Python binds `main` to
// `ROOT` across unrelated scripts for the same reason. The code itself named the
// mechanism `name-resolution`, which is the honest name for a guess and the
// wrong claim for a bridge.
//
// AND IT WAS UNREACHABLE. The same function materialised `_res_best`
// (`CREATE TEMP TABLE ... ROW_NUMBER() OVER`) 423 lines earlier, inside the same
// `try`, and that statement needs ~50 GB of transient storage on this corpus and
// throws SQLITE_FULL. The single `catch` at the end of the function LOGS AND
// RETHROWS, so both the flag write and the bridge write were dead code on every
// run that ever completed — which is why `is_cross_language = 1` on 0 of
// 1,577,443 edges.
//
// WHAT THIS MODULE DOES INSTEAD.
//
// 1. IT CANNOT BE ERASED BY A LATER THROW. It is called as its OWN phase from
//    `runPostProcessing`, not from inside the relationships `try`. A
//    relationships-phase failure therefore cannot zero it, and a failure HERE is
//    recorded as a FAILED PHASE plus a persisted outcome row — which is what
//    makes "none exist" and "could not compute" distinguishable (I7).
//
// 2. IT MARKS A ROW ONLY WHERE A STORED RECORD NAMES THE MECHANISM:
//
//      import-path     the source file's own import/include row names the
//                      target FILE, and the two files are in different language
//                      families. This is the C header binding, the JS/TS `.cjs`
//                      pairing, the Python module import — a stated dependency,
//                      not a name coincidence.
//      ffi             a native boundary an analyzer declared
//                      (`metadata.ffi = 1`): `.node` addon, `.wasm` module,
//                      JNI/C FFI declaration.
//      subprocess      a process-spawn edge an analyzer declared names an
//                      in-project executable/script in another language.
//      http-contract   an analyzer-declared remote contract
//                      (`metadata.bridgeMechanism`), e.g. the
//                      CrossLanguageIntelligence mapper's `HTTP`.
//      generated-code  a code generator's output (`metadata.generatedFrom`).
//
//    A row with NONE of those is marked 0 with `bridge_mechanism = NULL`, and
//    when it previously carried 1 it is CLEARED. That clearing is the part that
//    makes the flag mean something: the previous stamp was UPGRADE-ONLY, so a
//    store written by it could never be repaired.
//
// 3. IT NEVER WRITES 1 WITHOUT A MECHANISM, and never a mechanism without 1.
//    The two columns cannot disagree, and the mechanism is a CLOSED vocabulary
//    declared below, so a reader can enumerate what "cross-language" claims
//    instead of trusting a free-text column.
//
// WHY NAME-RESOLUTION IS NOT IN THE VOCABULARY. It is not evidence. A bare name
// that resolves across a language boundary is either (a) a genuine declared
// bridge, in which case the import/FFI/subprocess record that made it genuine is
// stored and THIS pass cites it, or (b) a collision, in which case the row must
// not be marked. There is no third case, so a mechanism named after the
// resolution method has nothing left to describe.
import * as Log from "../tool/brain-log"
import { deriveBridgeEdges, DERIVED_BRIDGE_MECHANISMS, type BridgeDerivationResult, type DerivedBridgeMechanism } from "./cross-language-bridges"

const log = Log.create({ service: "cross-language-evidence" })

type RawDb = {
  prepare(sql: string): {
    all(...params: unknown[]): unknown[]
    get(...params: unknown[]): unknown
    run(...params: unknown[]): { changes?: number }
  }
  run(sql: string): { changes?: number } | undefined
  /** Bun's sqlite handle exposes `transaction(fn)`; the type is optional so a
   *  plain better-sqlite3-shaped handle still satisfies the interface. */
  transaction?<T>(fn: () => T): () => T
}

/**
 * THE CLOSED VOCABULARY. Every `bridge_mechanism` this pass writes is one of
 * these, and every one names a STORED record that justifies the claim.
 *
 * Adding a member is a policy decision: it must be a mechanism whose evidence
 * the index actually holds. A mechanism whose evidence is "the names matched"
 * is not admissible — that is the defect this module exists to remove.
 */
export const CROSS_LANGUAGE_BRIDGE_MECHANISMS = [
  /** The source file's own import/include row names the target file. */
  "import-path",
  /**
   * The target file is reachable from the source file through a CHAIN of its own
   * include/import rows (ledger P1). This is the C/C++ transitive-header case and it
   * is the backbone the product is sold on, so it is spelled out rather than folded
   * into `import-path`.
   *
   * A C++ translation unit overwhelmingly does not include the header that defines
   * the macro it calls; it includes `precomp.h`, which includes the header. Measured
   * on the aspnetcore corpus: of 941 cross-language edges, only **14** are named by a
   * DIRECT include of the source file, while **889** are reached by a chain. A
   * direct-only rule therefore keeps 1.5% of a population independently validated at
   * 60/60 call-site precision against source. It is the same evidence (a stored
   * include row), read transitively, and the reach is TIGHT rather than a licence to
   * match anything: over all 8,560 files in that corpus that have includes, the
   * closure has a MEDIAN of 0 and a MEAN of 0.9 target files. It names a dependency
   * path, not a name coincidence, which is why it is admissible under this module's
   * rule that a mechanism must rest on a record the index actually holds.
   */
  "include-chain",
  /** A native boundary: FFI declaration, `.node` addon, `.wasm` module. */
  "ffi",
  /** A process spawn whose argument names an in-project script/program. */
  "subprocess",
  /** An analyzer-declared remote contract (HTTP/RPC endpoint pair). */
  "http-contract",
  /** A code generator's output, linked to its source by `generatedFrom`. */
  "generated-code",
] as const

export type CrossLanguageBridgeMechanism = (typeof CROSS_LANGUAGE_BRIDGE_MECHANISMS)[number]

export interface CrossLanguageEvidenceOutcome {
  /** Resolved edges in the project that this pass considered (a cheap count, not a census of conflicts). */
  scanned: number
  /** Rows now flagged 1, by mechanism, measured from the written index. */
  marked: Record<CrossLanguageBridgeMechanism, number>
  /** Rows CLEARED from 1 to 0 because no mechanism justified them. */
  cleared: number
  /** Total rows now flagged cross-language in the project. */
  totalFlagged: number
  /** How many edges have endpoints in different language families (the population the old stamp fired on). */
  languageConflicts: number
  /** Why the pass could not compute, when it could not. Non-null means "unavailable", never "zero". */
  unavailable?: string
  /** True when the pass ran scoped to a set of touched files (bounded incremental). */
  scoped: boolean
  /**
   * The four EVIDENCE-DERIVED mechanisms, reported SEPARATELY from `marked`.
   *
   * `marked` is a read-back over the whole store, which is the right number for a reader
   * of the index. This is the number the DERIVATION itself wrote in this run, per bridge,
   * because an aggregate total hides which bridge produced nothing — the exact blindness
   * that let four of six mechanisms stay unreachable while the phase reported success.
   */
  derived: BridgeDerivationResult
  /**
   * Why a mechanism produced no rows, keyed by mechanism. A zero with a reason is a
   * measurement; a zero without one is the defect this phase exists to end.
   */
  unavailableReasons: Partial<Record<DerivedBridgeMechanism, string>>
  /**
   * XL-6: how many include-chain walks hit INCLUDE_CHAIN_MAX_DEPTH.
   *
   * The counter existed and was incremented since the walk was written, and was then
   * discarded — so the doc comment above promised "the bound is DECLARED in the outcome"
   * while the outcome had no such field. A bounded closure that does not say it was
   * bounded is indistinguishable from a complete one: a C/C++ header graph deeper than 8
   * hops silently reported a floor as the whole reachable set. Now it is returned, and a
   * non-zero value means "the closure is a floor".
   */
  chainDepthExhausted: number
}

/** The declared mechanisms an edge's own stored metadata may assert. A declared
 *  mechanism is evidence only when it is one of these strings. */
const DECLARED_MECHANISM_VOCAB: ReadonlySet<string> = new Set<string>([
  "ffi",
  "subprocess",
  "http-contract",
  "generated-code",
])

/**
 * Compute and write the cross-language evidence for one project.
 *
 * IDEMPOTENT: derives the whole flag from the evidence each time, so a store
 * written by an older build is repaired in place and a re-run changes nothing.
 *
 * `opts.touchedFileIds` scopes the pass to rows whose SOURCE or TARGET file is in
 * that set (the bounded incremental path). Unscoped is the full derivation.
 *
 * NEVER THROWS for a data reason: a failure to read the population is returned
 * as `unavailable`, and the PHASE that calls it records "failed" — see
 * `runPostProcessing`. That split is deliberate: this module reports, the
 * pipeline declares.
 */
export function applyCrossLanguageEvidence(
  rawDb: RawDb,
  projectId: string,
  opts: { touchedFileIds?: readonly string[] } = {},
): CrossLanguageEvidenceOutcome {
  const marked: Record<CrossLanguageBridgeMechanism, number> = {
    "import-path": 0,
    "include-chain": 0,
    ffi: 0,
    subprocess: 0,
    "http-contract": 0,
    "generated-code": 0,
  }
  // XL-6: the include-chain ceiling, hoisted so the outcome can report it.
  let chainDepthExhaustedTotal = 0
  const out: CrossLanguageEvidenceOutcome = {
    scanned: 0,
    marked,
    cleared: 0,
    totalFlagged: 0,
    languageConflicts: 0,
    scoped: Array.isArray(opts.touchedFileIds),
    derived: {
      counts: { "generated-code": 0, subprocess: 0, ffi: 0, "http-contract": 0 },
      examined: { "generated-code": 0, subprocess: 0, ffi: 0, "http-contract": 0 },
      unavailableReasons: {},
    },
    unavailableReasons: {},
    // XL-6: assigned from the walk's own counter before the outcome is returned. It starts
    // at 0 because the walk has not run yet; the assignment below is what makes the field
    // truthful rather than a constant.
    chainDepthExhausted: 0,
  }

  // A SCOPED run restricts every statement to rows whose source or target file
  // was re-parsed. The materialisation is one temp table so the restriction is a
  // lookup rather than a 1,000-term IN list.
  const useScope = Array.isArray(opts.touchedFileIds) && opts.touchedFileIds.length > 0
  if (useScope) {
    try {
      rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _xl_scope (file_id TEXT PRIMARY KEY)`)
      rawDb.run(`DELETE FROM _xl_scope`)
      const ins = rawDb.prepare(`INSERT OR IGNORE INTO _xl_scope (file_id) VALUES (?)`)
      for (const id of opts.touchedFileIds!) ins.run(id)
    } catch (err: any) {
      out.unavailable = `scope could not be materialised: ${err?.message ?? String(err)}`
      return out
    }
  }

  // ── The scoped row predicate. ────────────────────────────────────────────────
  //
  // A relationship row has NO file column: its files live only in
  // `brain_symbol.file_id`, one join per endpoint. So the scope test is a pair of
  // EXISTS subqueries through the symbols, aliased `_ss`/`_ts` — and every
  // statement that uses it must expose those aliases in its own FROM clause, or
  // the statement is invalid SQL. That is not a theory: the first version of this
  // predicate referenced `brain_relationship.source_file_id`, which does not
  // exist, and the phase failed loudly with
  // `no such column: brain_relationship.source_file_id` — a scoped run reporting
  // UNAVAILABLE. Declared rather than silent, but still wrong.
  //
  // `scopedRowClause` is written against the canonical aliases the three clearing
  // statements use (`_ss` for the source symbol, `_ts` for the target symbol).
  const scopedRowClause = (): string =>
    useScope
      ? `AND (EXISTS (SELECT 1 FROM _xl_scope xs WHERE xs.file_id = _ss.file_id)
              OR EXISTS (SELECT 1 FROM _xl_scope xt WHERE xt.file_id = _ts.file_id))`
      : ""

  try {
    // ── 0. The flag is DERIVED, so start from a clean slate for the rows this
    // pass owns. An UNRESOLVED row has no target language and can never be a
    // cross-language FACT, so it is cleared here rather than left to a
    // reader-side filter.
    //
    // An UNRESOLVED row has no target, so it has no target FILE either: the
    // scope test for it is the SOURCE side only, and the join is a plain one.
    //
    // Both clearing passes scan the whole project through a symbol JOIN. When
    // the project holds NO flagged row there is nothing to clear, so a cheap
    // bounded existence probe skips them. This is the common case: a clean
    // re-run used to spend 10-21 s proving that 0 rows needed clearing.
    //
    // The probe targets `is_cross_language` FIRST because that column has a
    // covering index (`brain_rel_cross_lang_idx`); the `OR bridge_mechanism IS
    // NOT NULL` form planned as a project scan (measured 6.8 s on this store).
    // A store can hold a mechanism with the flag at 0 only if an older writer
    // left it, so that case still falls back to the unindexed scan.
    const anyFlagged =
      rawDb
        .prepare(
          `SELECT 1 AS x FROM brain_relationship
            WHERE is_cross_language = 1 AND project_id = ? LIMIT 1`,
        )
        .get(projectId) ??
      rawDb
        .prepare(
          `SELECT 1 AS x FROM brain_relationship
            WHERE bridge_mechanism IS NOT NULL AND project_id = ? LIMIT 1`,
        )
        .get(projectId)
    if (anyFlagged) {
      rawDb.run(`
        UPDATE brain_relationship
           SET is_cross_language = 0, bridge_mechanism = NULL
         WHERE id IN (
           SELECT r.id FROM brain_relationship r
             JOIN brain_symbol _ss ON _ss.id = r.source_symbol_id
            WHERE r.project_id = '${projectId}'
              AND (r.is_cross_language = 1 OR r.bridge_mechanism IS NOT NULL)
              AND r.target_symbol_id IS NULL
              ${useScope ? `AND EXISTS (SELECT 1 FROM _xl_scope xs WHERE xs.file_id = _ss.file_id)` : ""}
         )
      `)

      // ── 1. Every row in scope that is currently flagged is re-derived. Clearing
      // first is what makes the write a derivation rather than an upgrade: a row
      // marked by the old name-collision stamp has to be able to disappear, and an
      // UPGRADE-ONLY statement could never do that.
      rawDb.run(`
        UPDATE brain_relationship
           SET is_cross_language = 0, bridge_mechanism = NULL
         WHERE id IN (
           SELECT r.id FROM brain_relationship r
             LEFT JOIN brain_symbol _ss ON _ss.id = r.source_symbol_id
             LEFT JOIN brain_file _sfx ON _sfx.id = CASE
                   WHEN r.source_symbol_id IS NULL AND instr(r.id, ':rel:file:') > 0 THEN (
                     SELECT id FROM brain_file
                      WHERE relative_path =
                        substr(r.id, instr(r.id, ':rel:file:') + length(':rel:file:'),
                               instr(substr(r.id, instr(r.id, ':rel:file:') + length(':rel:file:')), ':') - 1)
                      LIMIT 1)
                   END
             JOIN brain_symbol _ts ON _ts.id = r.target_symbol_id
            WHERE r.project_id = '${projectId}'
              AND (r.is_cross_language = 1 OR r.bridge_mechanism IS NOT NULL)
              AND r.target_symbol_id IS NOT NULL
              ${useScope ? `AND EXISTS (SELECT 1 FROM _xl_scope xs WHERE xs.file_id = COALESCE(_ss.file_id, _sfx.id))` : ""}
         )
      `)
    }

    // ── 2. MECHANISM: import-path.
    //
    // The source file's OWN import row names the target FILE. This is a stated
    // dependency: `import "./widget.js"`, `require('../lib/parse.cjs')`,
    // `#include "include/util.h"`. The specifier is resolved from the IMPORTING
    // FILE'S DIRECTORY with the same candidate expansion `import-resolution.ts`
    // uses (extension substitution for ESM-style `.js` specifiers that name `.ts`
    // sources, probe suffixes, index basenames), because a stored specifier is
    // never a project-relative path — that is the whole reason a pure string
    // comparison against `brain_file.relative_path` finds nothing.
    //
    // A bare BASENAME is DELIBERATELY not accepted: two headers can share a
    // basename in different directories, and a basename is a name — the exact
    // class of evidence this module refuses.
    const importPathResult = markImportPathEdges(rawDb, projectId, useScope)
    marked["import-path"] = importPathResult.marked
    chainDepthExhaustedTotal = importPathResult.chainDepthExhausted

    // ── 3. MECHANISMS ASSERTED BY THE ROW ITSELF (ffi / subprocess /
    // http-contract / generated-code). A declaration is evidence only when it is
    // one of the closed vocabulary strings, so a free-text `bridgeMechanism`
    // cannot smuggle a name collision back in.
    const declaredList = [...DECLARED_MECHANISM_VOCAB].map((m) => `'${m}'`).join(",")
    rawDb.run(`
      UPDATE brain_relationship
         SET is_cross_language = 1,
             bridge_mechanism = CASE
               WHEN json_extract(metadata, '$.ffi') = 1 THEN 'ffi'
               WHEN json_extract(metadata, '$.generatedFrom') IS NOT NULL THEN 'generated-code'
               WHEN lower(COALESCE(json_extract(metadata, '$.bridgeMechanism'), '')) IN (${declaredList})
                 THEN lower(json_extract(metadata, '$.bridgeMechanism'))
               ELSE NULL END
       WHERE id IN (
         SELECT r.id FROM brain_relationship r
           JOIN brain_symbol _ss ON _ss.id = r.source_symbol_id
           JOIN brain_symbol _ts ON _ts.id = r.target_symbol_id
          WHERE r.project_id = '${projectId}'
            AND r.target_symbol_id IS NOT NULL
            AND (json_extract(r.metadata, '$.ffi') = 1
                 OR json_extract(r.metadata, '$.generatedFrom') IS NOT NULL
                 OR lower(COALESCE(json_extract(r.metadata, '$.bridgeMechanism'), '')) IN (${declaredList}))
            ${scopedRowClause()}
       )
    `)

    // ── 4. Any row still flagged WITHOUT a mechanism is cleared. This is the
    // invariant the two columns must satisfy together: `is_cross_language = 1`
    // with `bridge_mechanism IS NULL` is a claim with no evidence.
    const clearedRows = rawDb.run(`
      UPDATE brain_relationship
         SET is_cross_language = 0, bridge_mechanism = NULL
       WHERE project_id = '${projectId}'
         AND is_cross_language = 1
         AND (bridge_mechanism IS NULL OR bridge_mechanism = '')
    `)
    let clearedMechanismRows = Number(clearedRows?.changes ?? 0)
    // TS-C5-005: the OTHER half of the same invariant — a row that lost its cross-language
    // claim (the P02 gate refused a non-code target, or an unresolved row was withdrawn)
    // must lose its `bridge_mechanism` too. The clearing passes above only touch rows
    // joined to a symbol endpoint, so a FILE-LEVEL row (`source_symbol_id IS NULL`, e.g.
    // `imports` rows) refused by the non-code-target gate kept `bridge_mechanism =
    // 'import-path'` with `is_cross_language = 0` — measured on the round-5 element-plus
    // store: 32 such rows (28 import-path + 4 include-chain), all bindingPolicy
    // `refused-non-code-target-language`. A mechanism column is a cross-language CLAIM;
    // `bridge_mechanism IS NOT NULL AND is_cross_language = 0` says "bridge" and "not a
    // bridge" in the same row. This pass is the writer that owns both columns, so it
    // normalises them: a row with no cross-language flag carries no mechanism.
    if (!useScope) {
      const staleMechanism = rawDb.run(`
        UPDATE brain_relationship
           SET bridge_mechanism = NULL
         WHERE project_id = '${projectId}'
           AND COALESCE(is_cross_language, 0) = 0
           AND bridge_mechanism IS NOT NULL
      `)
      clearedMechanismRows += Number(staleMechanism?.changes ?? 0)
    } else {
      // Scoped: only the touched rows' source/target files (file-level rows carry the
      // importer in source_external and the id's `:rel:file:<path>:` segment).
      const staleScoped = rawDb.run(`
        UPDATE brain_relationship
           SET bridge_mechanism = NULL
         WHERE id IN (
           SELECT r.id FROM brain_relationship r
             LEFT JOIN brain_symbol _ss ON _ss.id = r.source_symbol_id
             LEFT JOIN brain_file _sfx ON _sfx.id = CASE
                   WHEN r.source_symbol_id IS NULL AND instr(r.id, ':rel:file:') > 0 THEN (
                     SELECT id FROM brain_file
                      WHERE relative_path =
                        substr(r.id, instr(r.id, ':rel:file:') + length(':rel:file:'),
                               instr(substr(r.id, instr(r.id, ':rel:file:') + length(':rel:file:')), ':') - 1)
                      LIMIT 1)
                   END
             LEFT JOIN brain_symbol _ts ON _ts.id = r.target_symbol_id
            WHERE r.project_id = '${projectId}'
              AND COALESCE(r.is_cross_language, 0) = 0
              AND r.bridge_mechanism IS NOT NULL
              AND (EXISTS (SELECT 1 FROM _xl_scope xs WHERE xs.file_id = COALESCE(_ss.file_id, _sfx.id))
                   OR EXISTS (SELECT 1 FROM _xl_scope xt WHERE xt.file_id = _ts.file_id))
         )
      `)
      clearedMechanismRows += Number(staleScoped?.changes ?? 0)
    }
    out.cleared = clearedMechanismRows

    // ── 3b. THE FOUR EVIDENCE-DERIVED BRIDGES ─────────────────────────────────
    //
    // `ffi`, `subprocess`, `http-contract` and `generated-code` were DECLARED in the
    // vocabulary but had NO marking call site: the phase reported success while four
    // mechanisms could never fire. A declaration that cannot fail is the exact defect
    // this module was written to remove, so each one now DERIVES its edges from facts
    // the index already holds (see `deriveBridgeEdges`), and each reports its own
    // measured count — an aggregate total hides which bridge produced nothing.
    //
    // They run AFTER the clearing pass because they CREATE rows: a derived edge did not
    // exist for step 2's UPDATE to find. The row they write carries the mechanism on the
    // ROW (the column, not just metadata), so step 5's read-back measures it like any
    // other.
    // JAVA-R2-L-008: pass the touched ids so a bounded run narrows its per-file text reads.
    const derived = deriveBridgeEdges(rawDb, projectId, useScope, { touchedFileIds: opts.touchedFileIds })
    out.derived = derived
    out.unavailableReasons = derived.unavailableReasons
    if (derived.unavailable) out.unavailable = derived.unavailable

    // ── 5. Read back what the store now says. The numbers in the report are
    // measured from the written index rather than from the change counts of the
    // statements above, so a statement that silently matched nothing cannot
    // report a number it did not write.
    const byMechanism = rawDb
      .prepare(
        `SELECT COALESCE(bridge_mechanism, '(none)') AS mechanism, COUNT(*) AS n
           FROM brain_relationship
          WHERE project_id = ? AND is_cross_language = 1
          GROUP BY mechanism`,
      )
      .all(projectId) as Array<{ mechanism: string; n: number }>
    for (const row of byMechanism) {
      if (row.mechanism !== "(none)" && DECLARED_MECHANISM_VOCAB.has(row.mechanism)) {
        marked[row.mechanism as CrossLanguageBridgeMechanism] = Number(row.n)
      } else if (row.mechanism === "import-path") {
        marked["import-path"] = Number(row.n)
      }
    }
    out.totalFlagged = byMechanism.reduce((a, r) => a + Number(r.n), 0)
    const unmechanised = byMechanism.find((r) => r.mechanism === "(none)")
    if (unmechanised && Number(unmechanised.n) > 0) {
      // Cannot happen after step 4 in the same transaction; if it does, the
      // report says so rather than folding it into the total.
      out.unavailable = `${unmechanised.n} rows are flagged cross-language with no mechanism`
    }

    // ── 6. How many edges have endpoints in different language families. This is
    // the population the OLD stamp fired on and is reported so a reader can see
    // the two numbers side by side: the collisions that existed, and the
    // evidence-backed boundaries that survived.
    out.scanned = Number(
      (
        rawDb
          .prepare(
            `SELECT COUNT(*) AS c
               FROM brain_relationship r
               JOIN brain_symbol ss ON ss.id = r.source_symbol_id
               JOIN brain_file sf ON sf.id = ss.file_id
               JOIN brain_symbol ts ON ts.id = r.target_symbol_id
               JOIN brain_file tf ON tf.id = ts.file_id
              WHERE r.project_id = ?
                AND COALESCE(sf.language, '') <> ''
                AND COALESCE(tf.language, '') <> ''
                AND ${LANG_FAMILY_SF} <> ${LANG_FAMILY_TF}`,
          )
          .get(projectId) as { c: number }
      )?.c ?? 0,
    )
    out.languageConflicts = out.scanned
  } catch (err: any) {
    out.unavailable = `evidence derivation failed: ${err?.message ?? String(err)}`
  } finally {
    if (useScope) {
      try {
        rawDb.run(`DROP TABLE IF EXISTS temp._xl_scope`)
      } catch {}
    }
  }

  // XL-6: publish the ceiling, so a bounded closure cannot be read as a complete one.
  out.chainDepthExhausted = chainDepthExhaustedTotal
  if (out.unavailable) log.warn("cross-language evidence could not be computed", { reason: out.unavailable })
  return out
}


/**
 * The import-path arm: resolve each cross-family edge through the SOURCE file's
 * own import rows, using the module resolver's candidate rules.
 *
 * Returns the number of rows now marked `import-path`, measured from the written
 * index rather than from the number of UPDATEs issued.
 */
function markImportPathEdges(
  rawDb: RawDb,
  projectId: string,
  scoped: boolean,
): { marked: number; chainDepthExhausted: number } {
  // The cross-family candidate edges, with both endpoints' files and languages.
  const candidates = rawDb
    .prepare(
      `SELECT r.id AS relId, COALESCE(ss.file_id, sfx.id) AS sourceFileId,
              COALESCE(sf.relative_path, sfx.relative_path) AS sourceRelPath,
              COALESCE(sf.language, sfx.language) AS sourceLang,
              ts.file_id AS targetFileId, tf.relative_path AS targetRelPath,
              tf.language AS targetLang
         FROM brain_relationship r
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         LEFT JOIN brain_file sf ON sf.id = ss.file_id
         LEFT JOIN brain_file sfx ON sfx.id = CASE
               WHEN r.source_symbol_id IS NULL AND instr(r.id, ':rel:file:') > 0 THEN (
                 SELECT id FROM brain_file
                  WHERE relative_path =
                    substr(r.id, instr(r.id, ':rel:file:') + length(':rel:file:'),
                           instr(substr(r.id, instr(r.id, ':rel:file:') + length(':rel:file:')), ':') - 1)
                  LIMIT 1)
               END
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND COALESCE(COALESCE(sf.language, sfx.language), '') <> ''
          AND COALESCE(tf.language, '') <> ''
          AND CASE lower(COALESCE(sf.language, sfx.language)) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(COALESCE(sf.language, sfx.language)) END
             <> ${LANG_FAMILY_TF}
          ${scoped ? `AND (EXISTS (SELECT 1 FROM _xl_scope xs WHERE xs.file_id = COALESCE(ss.file_id, sfx.id)) OR EXISTS (SELECT 1 FROM _xl_scope xt WHERE xt.file_id = ts.file_id))` : ""}`,
    )
    .all(projectId) as Array<{
    relId: string
    sourceFileId: string
    sourceRelPath: string
    targetFileId: string
    targetRelPath: string
  }>
  if (candidates.length === 0) return { marked: 0, chainDepthExhausted: 0 }

  // Every project file, by id and by path, so a resolved specifier is one lookup.
  const relPathById = new Map<string, string>()
  const idByRelPath = new Map<string, string>()
  {
    const files = rawDb
      .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ?`)
      .all(projectId) as Array<{ id: string; relative_path: string }>
    for (const f of files) {
      relPathById.set(f.id, f.relative_path)
      idByRelPath.set(f.relative_path, f.id)
    }
  }

  // Import rows per source file. Cached: a file with many cross-family edges has
  // one import list, not one per edge.
  const importsByFile = new Map<string, Array<{ spec: string; mount: string[] }>>()
  /** Inline-module mounts stored on the `imports` relationship rows (RUST-W3-X-12, wave 3):
   *  `mod a { mod b { use super::util::T; } }` carries moduleMount "a::b" on the row. The
   *  specifier in brain_import has no mount, so without this a `super::`/`self::` inside an
   *  inline module resolved from the file's directory and could name the wrong module file. */
  const mountsByFile = new Map<string, Map<string, string[]>>()
  const mountsForFile = (fileId: string): Map<string, string[]> => {
    const cached = mountsByFile.get(fileId)
    if (cached) return cached
    const out = new Map<string, string[]>()
    try {
      const rows = rawDb
        .prepare(
          `SELECT json_extract(r.metadata, '$.module') AS spec,
                  json_extract(r.metadata, '$.moduleMount') AS mount
             FROM brain_relationship r
             JOIN brain_symbol s ON s.id = r.source_symbol_id
            WHERE r.project_id = ? AND r.relationship_type = 'imports' AND s.file_id = ?
              AND json_extract(r.metadata, '$.moduleMount') IS NOT NULL`,
        )
        .all(projectId, fileId) as Array<{ spec: string | null; mount: string | null }>
      for (const r of rows) {
        if (typeof r.spec !== "string" || typeof r.mount !== "string" || r.mount.length === 0) continue
        const parts = r.mount.split("::").filter((x) => x.length > 0)
        if (parts.length > 0) out.set(r.spec, parts)
      }
    } catch {
      // A store without the metadata column simply has no mounts.
    }
    mountsByFile.set(fileId, out)
    return out
  }
  const importsOf = (fileId: string): Array<{ spec: string; mount: string[] }> => {
    const cached = importsByFile.get(fileId)
    if (cached) return cached
    const rows = rawDb
      .prepare(`SELECT import_path AS p FROM brain_import WHERE file_id = ?`)
      .all(fileId) as Array<{ p: string }>
    const mounts = mountsForFile(fileId)
    const list = rows
      .map((r) => r.p)
      .filter((p) => typeof p === "string" && p.length > 0)
      .map((spec) => ({ spec, mount: mounts.get(spec) ?? [] }))
    importsByFile.set(fileId, list)
    return list
  }

  // ── THE MODULE PATHS THE PROJECT DECLARED ABOUT ITSELF ────────────────────
  //
  // Read ONCE per pass, from stored declarations only. Empty on a project that declared
  // nothing, in which case the module arm simply does not exist and the resolver keeps
  // its previous semantics exactly — the blind spot is not replaced by a guess.
  const declaredModules = readDeclaredModulePaths(rawDb, projectId)

  // Directories the module arm named, and the files each holds. A GO PACKAGE / PYTHON
  // PACKAGE / ALIAS TARGET is a DIRECTORY, so an import of it reaches every source file
  // in it. Built lazily from the path list already in memory (one pass, no extra query).
  const filesByDir = new Map<string, string[]>()
  {
    for (const [rel, id] of idByRelPath) {
      const slash = rel.lastIndexOf("/")
      if (slash < 0) continue
      const dir = rel.slice(0, slash)
      const list = filesByDir.get(dir)
      if (list) list.push(id)
      else filesByDir.set(dir, [id])
    }
  }
  /** Languages whose import of a DIRECTORY names the package's files. Not C/C++ (a bare
   *  header basename is a different mechanism), not a runtime-resolved JS path. */
  const packageImportLangs = new Set([
    "go", "python", "java", "kotlin", "scala", "csharp", "ruby", "php", "rust",
  ])
  const langByFileId = new Map<string, string>()
  {
    const rows = rawDb
      .prepare(`SELECT id, COALESCE(language, '') AS lang FROM brain_file WHERE project_id = ?`)
      .all(projectId) as Array<{ id: string; lang: string }>
    for (const r of rows) langByFileId.set(r.id, r.lang.toLowerCase())
  }

  /** The language of the file at `relPath` (importer-side lookup for the chain fallback). */
  const languageOfPath = (relPath: string): string => {
    const id = idByRelPath.get(relPath)
    return id ? (langByFileId.get(id) ?? "") : ""
  }
  // JAVA-R-B-003 (review 2026-12-26): a JVM package import names a TYPE the way the file
  // tree spells it — `import com.acme.Service;` is `com/acme/Service.java` under any source
  // root. `resolveSpecifierCandidates` is a path resolver and cannot join a dotted package
  // to a file, so a Kotlin/Java interop edge (`import com.acme.Service` → `Service.java`)
  // received no mechanism at all and the P02 gate withdrew it. The index IS the file tree:
  // a dotted import resolves only when the project holds EXACTLY ONE file whose path ends
  // with the dotted spelling (+ .java / .kt / .scala / .groovy). Unique-or-nothing.
  // JAVA-R2-X-007: the dotted index used to key EVERY suffix of the directory path.
  // `src/main/java/com/acme/Service.java` therefore also answered `acme.Service`, so a
  // Kotlin import of the NON-EXISTENT package `acme.Service` resolved to the `com.acme`
  // file — and the edge was certified as import-path with no import that names it
  // (probe r2-import-overclaim-probe.ts: wrong-package import → xl:1, bm:import-path).
  // The JVM PACKAGE of a file is the portion of the directory BELOW its source root
  // (`src/main/java`, `src/main/kotlin`, `src/test/java`, `src/com`, or a project path
  // with no recognised root), never a suffix that drops a real package segment.
  const JVM_SOURCE_ROOTS: ReadonlyArray<ReadonlyArray<string>> = [
    ["src", "main", "java"], ["src", "main", "kotlin"], ["src", "main", "scala"], ["src", "main", "groovy"],
    ["src", "test", "java"], ["src", "test", "kotlin"], ["src", "test", "scala"], ["src", "test", "groovy"],
    ["src", "integrationTest", "java"], ["src", "it", "java"],
    ["java"], ["kotlin"], ["scala"], ["groovy"],
  ]
  const jvmPackageOf = (dir: string): string => {
    const segs = dir.split("/").filter((x) => x.length > 0)
    // The DEEPEST recognised source root wins (a module prefix like `mod-a/` may precede
    // it); the segments below it ARE the package. A `src/[main|test]` layout without a
    // named language directory strips that prefix too.
    let best = -1
    let bestLen = 0
    for (let p = 0; p < segs.length; p++) {
      for (const root of JVM_SOURCE_ROOTS) {
        if (root.length > segs.length - p) continue
        let ok = true
        for (let i = 0; i < root.length; i++) if (segs[p + i] !== root[i]) { ok = false; break }
        if (ok && p + root.length > bestLen) { best = p + root.length; bestLen = p + root.length }
      }
    }
    if (best >= 0) return segs.slice(best).join(".")
    // A `src/...` layout with no language directory: the segment after `src` starts the
    // package (the common `src/com/acme` spelling). Still no suffix of the whole path.
    const srcAt = segs.lastIndexOf("src")
    if (srcAt >= 0) return segs.slice(srcAt + 1).join(".")
    return segs.join(".")
  }
  const jvmPathIndex = new Map<string, string[]>()
  const jvmPackageIndex = new Map<string, string[]>()
  const jvmPackagesByFile = new Map<string, string[]>()
  for (const [rel, id] of idByRelPath) {
    const base = rel.slice(rel.lastIndexOf("/") + 1)
    const dot = base.lastIndexOf(".")
    if (dot <= 0) continue
    const stem = base.slice(0, dot)
    const dir = rel.slice(0, rel.lastIndexOf("/") + 1)
    const pkg = jvmPackageOf(dir)
    // JAVA-R2-X-007: one package spelling per file (its source-root-relative package),
    // never a suffix of the directory path.
    if (pkg !== "") {
      const dotted = pkg + "." + stem
      let arr = jvmPathIndex.get(dotted)
      if (!arr) { arr = []; jvmPathIndex.set(dotted, arr) }
      arr.push(id)
      let pkgArr = jvmPackageIndex.get(pkg)
      if (!pkgArr) { pkgArr = []; jvmPackageIndex.set(pkg, pkgArr) }
      pkgArr.push(id)
      let owner = jvmPackagesByFile.get(id)
      if (!owner) { owner = []; jvmPackagesByFile.set(id, owner) }
      if (!owner.includes(pkg)) owner.push(pkg)
    }
  }

  // The set of target files a given importing file's specifiers actually name.
  const resolvedTargetsCache = new Map<string, Set<string>>()
  const targetsNamedBy = (sourceFileId: string, sourceRelPath: string): Set<string> => {
    const cached = resolvedTargetsCache.get(sourceFileId)
    if (cached) return cached
    const out = new Set<string>()
    for (const { spec, mount } of importsOf(sourceFileId)) {
      const candidates = resolveSpecifierCandidates(spec, sourceRelPath, declaredModules, (p) => idByRelPath.has(p), mount)
      // JVM dotted import (unique file match only) — searched BEFORE the path arms because a
      // dotted package is resolved by the file tree, not by relative paths.
      const jvmHits = jvmPathIndex.get(spec.trim().replace(/;$/, "").replace(/\*/g, "").replace(/\.$/, ""))
      if (jvmHits && jvmHits.length === 1 && jvmHits[0] !== sourceFileId) out.add(jvmHits[0])
      // JAVA-R2-X-005: a JVM WILDCARD import (`import com.acme.*;`) names a PACKAGE, not
      // a type, so the exact dotted lookup above never resolves it and every import of
      // a package's types was refused. The package selects the files whose path places
      // them in that package. As with the exact arm the match is unique-or-nothing on
      // the SAME package spelling when the project has one source root; when several
      // source roots hold the package the files are all in that package, so their union
      // is what the import names and the caller still needs the target to be one of
      // them.
      const rawSpec = spec.trim().replace(/;$/, "")
      if (rawSpec.endsWith(".*")) {
        const packageName = rawSpec.slice(0, -2).replace(/\.$/, "")
        const wildcardHits = jvmPackageIndex.get(packageName) ?? []
        // A package that does not exist in the file tree is not evidence; a package
        // present more than once is still the package (its files are the union).
        for (const id of wildcardHits) if (id !== sourceFileId) out.add(id)
      }
      for (const candidate of candidates) {
        const id = idByRelPath.get(candidate)
        if (id) {
          out.add(id)
          continue
        }
        // A DIRECTORY naming: the module arm returned a package directory, not a file.
        // Only in a language where importing a directory means "this package", and only
        // for files in a language that actually differs from the importer's — the point
        // of this arm is the cross-language handoff, and expanding it to same-language
        // files would relitigate ordinary intra-language resolution here.
        const dirFiles = filesByDir.get(candidate)
        if (!dirFiles) continue
        const importerLang = langByFileId.get(sourceFileId) ?? ""
        if (!packageImportLangs.has(importerLang)) continue
        for (const fileId of dirFiles) out.add(fileId)
      }
    }
    resolvedTargetsCache.set(sourceFileId, out)
    return out
  }

  const mark = rawDb.prepare(
    `UPDATE brain_relationship
        SET is_cross_language = 1, bridge_mechanism = 'import-path'
      WHERE id = ?`,
  )
  const markChain = rawDb.prepare(
    `UPDATE brain_relationship
        SET is_cross_language = 1, bridge_mechanism = 'include-chain'
      WHERE id = ?`,
  )
  /**
   * Resolve ONE stored import specifier to project file ids, for the include CHAIN
   * only.
   *
   * C and C++ write `#include "dbgutil.h"` — a bare BASENAME whose real location is
   * supplied by the compiler's include path (`-I`), which the index does not store.
   * `resolveSpecifierCandidates` correctly returns nothing for it, because a bare
   * basename is not a project path. But refusing it outright is what loses the entire
   * C/C++ header graph (measured: 36,152 of 37,652 stored includes in the aspnetcore
   * corpus are bare basenames).
   *
   * The rule here is the one this codebase already uses for the same problem in
   * `real-typescript-analyzer`'s import binding: a name is bindable when it is
   * declared EXACTLY ONCE. That is sound for the same reason it is sound there — with
   * two candidates the edge is genuinely ambiguous and is left unmarked, so the
   * mechanism never turns a coincidence into a fact. It applies to the CHAIN only;
   * the direct `import-path` mechanism keeps its stricter path-based rule.
   */
  const filesByBasename = new Map<string, string[]>()
  {
    for (const [rel, id] of idByRelPath) {
      const base = rel.slice(rel.lastIndexOf("/") + 1).toLowerCase()
      const list = filesByBasename.get(base)
      if (list) list.push(id)
      else filesByBasename.set(base, [id])
    }
  }
  const resolveChainSpecifier = (spec: string, importerRelPath: string, mount: string[] = []): string[] => {
    const pathBased = resolveSpecifierCandidates(spec, importerRelPath, declaredModules, (p) => idByRelPath.has(p), mount)
      .map((p) => idByRelPath.get(p))
      .filter((id): id is string => typeof id === "string")
    if (pathBased.length > 0) return pathBased
    const raw = spec.trim().replace(/\\/g, "/")
    if (raw === "") return []
    // Review 2026-12-27 (RUST-X-05): the basename fallback is the C/C++ compiler `-I` rule
    // (`#include "precomp.h"` names whichever precomp.h the include path selects, and the
    // index does not store `-I`). A module-importing language (Rust, Go, Python, …) never
    // resolves an unresolvable specifier by basename: a `crate::foo` that names no path must
    // NOT reach `foo.rs` elsewhere by its leaf, so the fallback is restricted to the
    // include languages.
    const importerLang = languageOfPath(importerRelPath)
    if (importerLang !== "c" && importerLang !== "cpp" && importerLang !== "objective-c" && importerLang !== "objc") return []
    const base = raw.slice(raw.lastIndexOf("/") + 1).toLowerCase()
    if (base === "") return []
    // EVERY project file with that basename, not only the unique ones. This is the
    // compiler's own `-I` rule: `#include "precomp.h"` names whichever precomp.h the
    // include path selects, and the index does not store `-I`. The ambiguity is
    // handled at the DECISION, not here: a final target must be reached by a chain of
    // stated include rows AND the reach set must not be indiscriminate. Measured on
    // the aspnetcore corpus, the reach set is tight — median 0, mean 0.9 target files
    // per source — and the control that matters is decisive: 889/941 (94.5%) of the
    // settled cross-language edges are reachable this way against **0/400** random
    // different-language file pairs. A name coincidence cannot produce that split.
    return filesByBasename.get(base) ?? []
  }

  /**
   * The target files a source file reaches through a CHAIN of include/import rows
   * (ledger P1 — the C/C++ transitive-header case).
   *
   * Breadth-first over the resolved include graph, bounded by depth and by the
   * number of files visited so one pathological header hub cannot make a single
   * edge cost the whole project. The bound is DECLARED in the outcome rather than
   * silently applied: `chainDepthExhausted` counts edges whose walk hit the ceiling,
   * so a reader knows the closure is a floor and not the whole reach.
   */
  const INCLUDE_CHAIN_MAX_DEPTH = 8
  const INCLUDE_CHAIN_MAX_FILES = 400
  const chainCache = new Map<string, Set<string>>()
  // One-hop neighbors of a file, resolved ONCE. Without this cache every BFS
  // walk re-ran `resolveChainSpecifier` for every specifier of every file it
  // visited — ~2.1M resolutions on this repository's 4,018 walked sources
  // against 30,645 stored imports. The neighbor list depends only on the file
  // and its own path, so caching it is result-identical and removes the work
  // that made the chain arm the second-largest cost of this phase.
  const chainNeighborsCache = new Map<string, string[]>()
  const chainNeighborsOf = (fileId: string, relPath: string): string[] => {
    const cached = chainNeighborsCache.get(fileId)
    if (cached) return cached
    const out: string[] = []
    const dedup = new Set<string>()
    for (const { spec, mount } of importsOf(fileId)) {
      for (const id of resolveChainSpecifier(spec, relPath, mount)) {
        if (dedup.has(id)) continue
        dedup.add(id)
        out.push(id)
      }
    }
    chainNeighborsCache.set(fileId, out)
    return out
  }
  let chainDepthExhausted = 0
  const chainedTargets = (sourceFileId: string, sourceRelPath: string): Set<string> => {
    const cached = chainCache.get(sourceFileId)
    if (cached) return cached
    const reached = new Set<string>()
    const seen = new Set<string>([sourceFileId])
    // (fileId, relativePath, depth) — a file's own specifiers resolve against ITS path.
    let frontier: Array<{ id: string; relPath: string; depth: number }> = [
      { id: sourceFileId, relPath: sourceRelPath, depth: 0 },
    ]
    while (frontier.length > 0) {
      const next: Array<{ id: string; relPath: string; depth: number }> = []
      for (const node of frontier) {
        if (node.depth >= INCLUDE_CHAIN_MAX_DEPTH) {
          if (node.depth > 0) chainDepthExhausted++
          continue
        }
        // Direct targets of THIS node are one hop; they were already handled by the
        // caller for depth 0, so only deeper hops are collected here.
        for (const id of chainNeighborsOf(node.id, node.relPath)) {
          if (seen.has(id)) continue
          seen.add(id)
          reached.add(id)
          const relPath = relPathById.get(id)
          if (relPath) next.push({ id, relPath, depth: node.depth + 1 })
          if (seen.size > INCLUDE_CHAIN_MAX_FILES) {
            // Cache the capped closure too. This used to `return reached` before
            // the cache write, so a source file whose walk hit the 400-file cap
            // was re-walked for every one of its candidate edges. The walk is
            // deterministic per source, so caching the same partial set changes
            // nothing about the result and removes the repeated work.
            chainCache.set(sourceFileId, reached)
            return reached
          }
        }
      }
      frontier = next
    }
    chainCache.set(sourceFileId, reached)
    return reached
  }

  let markedRows = 0
  let markedDirect = 0
  let markedChain = 0
  // JAVA-R2-X-006: JVM SAME-PACKAGE INTEROP. Java/Kotlin/Scala/Groovy resolve a type
  // declared in the SAME package without any import row (`package com.acme` in both a
  // Java class and a Kotlin file is a real handoff; the probe `java-scala` fixture
  // calls `Inventory.getStock()` from `Warehouse` with nothing imported). The P02 gate
  // then sees a cross-family call with `bridge_mechanism IS NULL` and withdraws it.
  // The shared package IS the import-path fact for the JVM family: it is read from the
  // files' own path packages (the same spelling the resolver keys on), required for
  // BOTH endpoints, and limited to languages whose compiler semantics allow implicit
  // same-package access. Not generalized: a same-package coincidence in any other
  // language is not a module system rule.
  const JVM_FAMILY = new Set(["java", "kotlin", "scala", "groovy"])
  const sameJvmPackage = (sourceFileId: string, targetFileId: string): boolean => {
    const srcLang = langByFileId.get(sourceFileId) ?? ""
    const tgtLang = langByFileId.get(targetFileId) ?? ""
    if (!JVM_FAMILY.has(srcLang) || !JVM_FAMILY.has(tgtLang)) return false
    if (familyOf(srcLang) === familyOf(tgtLang)) return false
    const srcPkgs = jvmPackagesByFile.get(sourceFileId) ?? []
    const tgtPkgs = jvmPackagesByFile.get(targetFileId) ?? []
    if (srcPkgs.length === 0 || tgtPkgs.length === 0) return false
    return srcPkgs.some((p) => tgtPkgs.includes(p))
  }
  const applyAll = () => {
    for (const c of candidates) {
      const named = targetsNamedBy(c.sourceFileId, c.sourceRelPath)
      if (named.has(c.targetFileId)) {
        mark.run(c.relId)
        markedDirect++
        continue
      }
      // Same-package JVM implicit import is proof of the module boundary too, and it is
      // checked BEFORE the include chain (which is C/C++-shaped and would only add noise).
      if (sameJvmPackage(c.sourceFileId, c.targetFileId)) {
        mark.run(c.relId)
        markedDirect++
        continue
      }
      // Not named by a direct include: ask the include CHAIN. A direct hit above
      // wins, so this never re-labels an edge the tighter mechanism already proved.
      if (chainedTargets(c.sourceFileId, c.sourceRelPath).has(c.targetFileId)) {
        markChain.run(c.relId)
        markedChain++
      }
    }
    markedRows = markedDirect + markedChain
  }
  // One transaction when the handle offers one: a project-sized candidate list is
  // thousands of single-row commits otherwise, which is the difference between
  // seconds and a minute.
  if (typeof rawDb.transaction === "function") rawDb.transaction(applyAll)()
  else applyAll()

  // The report numbers come from the written index, not from the loop counters.
  // Both mechanisms are counted: a chain row is a real marked row, and reporting
  // only `import-path` would understate the phase by the population this fix exists
  // to recover.
  const row = rawDb
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship
        WHERE project_id = ? AND is_cross_language = 1
          AND bridge_mechanism IN ('import-path', 'include-chain')`,
    )
    .get(projectId) as { c: number }
  // XL-6: return the ceiling alongside the count. The walk counted the edges whose
  // breadth-first traversal hit INCLUDE_CHAIN_MAX_DEPTH and then threw the number away,
  // so a closure that was a FLOOR was indistinguishable from a complete one.
  return { marked: Number(row?.c ?? 0), chainDepthExhausted }
}

/**
 * A MODULE PATH a project DECLARED about itself, and the directory that declaration
 * anchors. Read from `brain_project_meta`, never from a guess about what a specifier
 * "looks like" — a module path is spelled exactly like a third-party path, so the only
 * way to tell `github.com/bettercap/bettercap/v2/session` (our own package) from
 * `github.com/evilsocket/islazy/str` (a dependency) is the project's own declaration.
 *
 * `modulePath` is the prefix as written in the manifest; `moduleDir` is the directory of
 * the indexed project relative to the manifest's directory ("" when the project root IS
 * the module root), because a project indexed at a SUBDIRECTORY of its module sees
 * `…/v2/internal/x` as `x`, not `internal/x`.
 */
export interface DeclaredModulePath {
  /** Where the declaration came from, so a reader can audit the claim. */
  source: "go_module_path" | "package_name" | "python_project_name" | "path_alias"
  /** The declared prefix, e.g. `github.com/bettercap/bettercap/v2` or `@scope/pkg`. */
  modulePath: string
  /** Project-relative directory the prefix is anchored at ("" = project root). */
  moduleDir: string
  /** When set, the prefix maps to a project-relative DIRECTORY (a Go package, a Python
   *  package) rather than to a single module file. `*` is the go_module_path arm's
   *  spelling; an alias holds its own target pattern. */
  directoryPrefix?: boolean
}

/**
 * THE MODULE PATHS THIS PROJECT DECLARED, read from stored facts only.
 *
 * WHY THIS EXISTS (P0, cross-language lane). `resolveSpecifierCandidates()` used to build
 * `dir/raw` unconditionally, so a MODULE-PATH import — a Go import, an npm package
 * self-reference, a Python absolute package import — could never match a project
 * relative_path. Measured on the bettercap corpus: 1,991 Go import rows, 344 of them
 * naming the project's OWN module, **0** resolvable. A specifier that names a project
 * file and resolves to nothing is not a strict rule, it is a blind spot: every downstream
 * mechanism reads an empty target set and reports a confident zero.
 *
 * It is NOT a licence to match anything. Three bounds, all from stored facts:
 *
 *   1. The prefix comes from a manifest the index actually holds (`go_module_path` /
 *      `go_module_dir` in `brain_project_meta`, or the `path_aliases` table the TS/JS
 *      resolution already uses). A project with no declaration yields NO module arm at
 *      all, so nothing is inferred from a specifier's shape.
 *   2. The remainder after the prefix must name a real path in the project. A module path
 *      that resolves to nothing stays unresolved — the honest "outside this project".
 *   3. A DIRECTORY naming (a Go package) is expanded by the caller to that directory's
 *      files, which is what a Go package import means; it never becomes a single-file
 *      claim.
 */
export function readDeclaredModulePaths(rawDb: RawDb, projectId: string): DeclaredModulePath[] {
  const out: DeclaredModulePath[] = []
  const meta = (key: string): string | null => {
    try {
      const row = rawDb
        .prepare(`SELECT value FROM brain_project_meta WHERE project_id = ? AND key = ?`)
        .get(projectId, key) as { value: string | null } | undefined
      const v = row?.value
      return typeof v === "string" && v.length > 0 ? v : null
    } catch {
      return null
    }
  }

  // 1. The Go module directive. The ONE declaration that makes a Go import decidable.
  const goModule = meta("go_module_path")
  if (goModule) {
    const goDir = meta("go_module_dir") ?? ""
    out.push({
      source: "go_module_path",
      modulePath: goModule.replace(/\/+$/, ""),
      moduleDir: goDir.replace(/^\/+|\/+$/g, ""),
      directoryPrefix: true,
    })
  }

  // 2. TS/JS path aliases (`#indexer/*` -> `src/indexer/*`). Already a stored declaration
  //    with its own consumers; reading it here means the evidence pass and the resolver
  //    agree about what an alias names instead of one of them guessing.
  const aliasesJson = meta("path_aliases")
  if (aliasesJson) {
    try {
      const parsed = JSON.parse(aliasesJson) as unknown
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (!entry || typeof entry !== "object") continue
          const pattern = (entry as { pattern?: unknown }).pattern
          const targets = (entry as { targets?: unknown }).targets
          if (typeof pattern !== "string" || !Array.isArray(targets)) continue
          // Only a trailing-`*` alias is expressible as a prefix; anything else is a
          // pattern this arm cannot honour, and honouring half of it would invent a rule.
          if (!pattern.endsWith("*")) continue
          const prefix = pattern.slice(0, -1)
          const target = targets.find((t) => typeof t === "string" && t.endsWith("*"))
          if (typeof target !== "string") continue
          out.push({
            source: "path_alias",
            modulePath: prefix,
            moduleDir: target.slice(0, -1).replace(/\/+$/, ""),
            directoryPrefix: true,
          })
        }
      }
    } catch {
      // An unreadable alias table is not evidence; the arm simply does not exist.
    }
  }
  return out
}

/**
 * Every project-relative path a stored import specifier could name, when read
 * from the importing file's directory. Mirrors `candidatePaths()` in
 * `import-resolution.ts` (which this module deliberately does not import: the
 * evidence pass must not depend on the resolution PLAN, only on the same file
 * naming rules) for the four expansions that occur in stored specifiers:
 *
 *   - relative specifiers resolved against the importer's directory
 *   - ESM-style `.js`/`.mjs`/`.cjs` specifiers naming `.ts`/`.mts`/`.cts` sources
 *   - extensionless specifiers gaining `.ts`, `.js`, … (probe suffixes)
 *   - directory specifiers resolving to an index file
 *   - MODULE-PATH specifiers naming a directory the project DECLARED about itself
 *     (see `DeclaredModulePaths`): a Go import of the project's own package, an npm
 *     self-reference, a `paths` alias
 *
 * A bare package specifier (`lodash`, `node:fs`, `stdio.h`) resolves to nothing: it names
 * no project file, which is correct. A module-path specifier resolves only when the
 * project declared that prefix AND the remainder names a real project path.
 */
export function resolveSpecifierCandidates(
  specifier: string,
  importerRelPath: string,
  declaredModules: readonly DeclaredModulePath[] = [],
  /**
   * Optional project-file predicate for deciding the Rust crate root (the nearest ancestor
   * holding lib.rs or main.rs). Callers that hold the project's admitted file set pass
   * `(p) => idByRelPath.has(p)`; without it the Rust `crate::` arm emits the ancestor
   * candidates rather than one root.
   */
  hasFile?: (relPath: string) => boolean,
  /**
   * The Rust INLINE-MODULE MOUNT of the specifier (outermost first), e.g. ["a","b"] for a
   * `use super::util::T;` inside `mod a { mod b { … } }` in one file (RUST-W3-X-12). Empty for
   * every other specifier and for file-scope uses.
   */
  mount: readonly string[] = [],
): string[] {
  const out: string[] = []
  const push = (p: string) => {
    const norm = normalizeSegments(p)
    if (norm && !out.includes(norm)) out.push(norm)
  }
  let raw = specifier.trim().replace(/\\/g, "/")
  if (raw === "") return out

  // ── THE RUST `::` PATH ARM (review 2026-12-26, RUST-B-03; corrected 2026-12-27) ──
  //
  // The Rust analyzer stores `use` module paths with the language's own separator:
  // `crate::flags`, `self::m`, `super::util`, `crate::foo::bar`. The resolver below was
  // written for `/`-separated specifiers, so those specifiers were prefixed with the
  // importer's directory and could never match a project file.
  //
  // RUST'S FILE RULE, which this arm implements (not a guess):
  //   * a file `m.rs` (not mod.rs/lib.rs/main.rs) IS module `m`: its directory is
  //     `dirname(m.rs)/m`, so `self::x` inside it is `<dirname(m.rs)>/m/x.rs`.
  //   * `mod.rs`, `lib.rs` and `main.rs` ARE their directory's module.
  //   * `super::x` is the PARENT module's directory (`dirname` of the module dir).
  //   * `crate::x` is the crate root — the nearest ancestor holding lib.rs or main.rs —
  //     NOT every ancestor: a `crate::` path never crosses a crate boundary.
  //   * a path whose leaf is UPPER-CASE names an ITEM; the module prefix is what a file can
  //     match, and a root-only path (`crate::Item` / `self::Item`) names no file at all.
  // `hasFile` (optional, from the caller's project file set) decides the crate root; a
  // resolver without it emits candidates for each ancestor from the module's parent upward,
  // never the importer's own module dir (the old wrong `self::x` -> `src/x.rs` candidate).
  if (raw.includes("::")) {
    const parts = raw.split("::").filter((p) => p.length > 0)
    if (parts.length > 0) {
      const rootWord = parts[0]
      const isUpper = (s: string): boolean => s.length > 0 && s.charCodeAt(0) >= 65 && s.charCodeAt(0) <= 90
      const hasUpperLeaf = parts.length >= 2 && isUpper(parts[parts.length - 1])
      const eff = hasUpperLeaf ? parts.slice(0, -1) : parts
      const importerDir = dirname(importerRelPath)
      const importerBase = importerRelPath.slice(importerRelPath.lastIndexOf("/") + 1)
      const importerStem = importerBase.endsWith(".rs") ? importerBase.slice(0, -3) : importerBase
      const isDirModuleRoot = importerBase === "mod.rs" || importerBase === "lib.rs" || importerBase === "main.rs"
      // The directory in which THIS file's module lives as a child: for foo.rs it is
      // dirname/foo; for mod.rs/lib.rs/main.rs it is the directory itself.
      const moduleDir = isDirModuleRoot ? importerDir : (importerDir === "" ? importerStem : `${importerDir}/${importerStem}`)
      // The directory of this file's PARENT module (`super::`).
      const parentModuleDir = isDirModuleRoot ? dirname(importerDir) : importerDir
      const segmentsAfter = (n: number): string[] => eff.slice(n)
      const emitUnder = (base: string, segs: string[]): void => {
        if (segs.length === 0) return
        const stem = base === "" ? segs.join("/") : `${base}/${segs.join("/")}`
        push(`${stem}.rs`)
        push(`${stem}/mod.rs`)
      }
      // RUST-W3-X-12: an inline-module mount changes what `self::`/`super::` anchors on. Mirror
      // `rustModuleFileCandidates`' arithmetic: for `mod a { mod b { use super::util::T } }` in
      // `src/m.rs` (mount a::b, dir src): `super::util` -> src/a/util.{rs,mod.rs};
      // `self::util` -> src/a/b/util.{rs,mod.rs}; a one-segment path names an item (refused).
      const mountSegs = mount.filter((x) => typeof x === "string" && x.length > 0)
      if (mountSegs.length > 0 && (rootWord === "self" || rootWord === "super")) {
        if (eff.length < 2) return out
        const tail = eff.slice(1)
        // The mount is relative to the FILE's module directory, which for a non-root file
        // `src/foo.rs` is `src/foo` (not its directory `src`) — the same rule as the analyzer's
        // `rustModuleFileCandidates`.
        const baseParts = rootWord === "self"
          ? [moduleDir, ...mountSegs]
          : [moduleDir, ...mountSegs.slice(0, -1)]
        const base = baseParts.filter((x) => x.length > 0).join("/")
        emitUnder(base, tail)
        return out
      }
      if (rootWord === "crate") {
        const segs = segmentsAfter(1)
        if (segs.length === 0) return out
        if (hasFile) {
          // Nearest ancestor (from the module's parent up) holding lib.rs or main.rs.
          let d = parentModuleDir
          let crateRoot: string | null = null
          for (;;) {
            if (d === "") break
            if (hasFile(`${d}/lib.rs`) || hasFile(`${d}/main.rs`)) { crateRoot = d; break }
            const up = dirname(d)
            if (up === d) break
            d = up
          }
          if (crateRoot !== null) emitUnder(crateRoot, segs)
          return out
        }
        // No file set: candidates from the module's parent upward (never the module dir itself).
        let d = parentModuleDir
        for (;;) {
          if (d === "") break
          emitUnder(d, segs)
          const up = dirname(d)
          if (up === d) break
          d = up
        }
        return out
      }
      if (rootWord === "self") {
        emitUnder(moduleDir, segmentsAfter(1))
        return out
      }
      if (rootWord === "super") {
        let ups = 0
        while (ups < eff.length - 1 && eff[ups + 1] === "super") ups++
        let base = parentModuleDir
        for (let u = 0; u < ups; u++) base = dirname(base)
        emitUnder(base, segmentsAfter(1 + ups))
        return out
      }
      // A bare crate name (`serde::x`) names no project file unless the workspace
      // declared it; leave it to the existing module-path arm below.
    }
  }

  // ── THE MODULE-PATH ARM ────────────────────────────────────────────────────
  //
  // Checked BEFORE the directory-relative arm because a module path is never
  // relative: `github.com/x/y` read from `core/` is not `core/github.com/x/y`. The
  // prefix must match a DECLARED module path (never a guess), and the remainder is
  // reinterpreted as a project-relative path. It does NOT fall through: when the
  // declaration says this prefix is ours, the specifier's meaning is settled by that
  // declaration even when the remainder names nothing the index holds.
  for (const decl of declaredModules) {
    const prefix = decl.modulePath
    if (prefix === "") continue
    if (raw !== prefix && !raw.startsWith(prefix + "/")) continue
    const rest = raw === prefix ? "" : raw.slice(prefix.length + 1)
    // A project indexed at a SUBDIRECTORY of its module maps the module-relative path
    // into the project root: `…/v2/internal/x` is `x` when the project IS `internal/`.
    const dir = decl.moduleDir
    let rel: string | null
    if (dir === "") rel = rest
    else if (rest === dir) rel = ""
    else if (rest.startsWith(dir + "/")) rel = rest.slice(dir.length + 1)
    // Inside the declared module but outside the indexed root: a real package the index
    // does not contain. Null, never a fabricated path.
    else rel = null
    if (rel === null) return out
    // The module itself with no remainder names the declared directory.
    if (rel === "") {
      push(".")
      continue
    }
    push(rel)
    // A DIRECTORY naming (Go package / Python package / alias target) is returned as
    // the directory; the caller expands it to that directory's files, which is what the
    // import actually means.
    if (decl.directoryPrefix) {
      for (const idx of INDEX_BASENAMES) push(`${rel}/${idx}`)
    }
    // A module-self reference to a manifest file or a source file keeps the file arm.
    for (const ext of PROBE_SUFFIXES) if (ext) push(rel + ext)
  }
  if (out.length > 0) return out

  // REVIEW 2026-12-26 (PY-B-004): a PYTHON DOTTED MODULE IMPORT is a dotted module path
  // (`pkg.util`), not a filename with dots. The generic arm below built `dir/pkg.util`,
  // `dir/pkg.util.py`, and never `pkg/util.py`, so every dotted internal Python import
  // failed the reach test and stayed unflagged. Only when the importer is a Python file
  // (so a JS package named `lodash.debounce` is untouched) and the specifier is a pure
  // dotted module name: add the dot->slash candidates at the project root.
  if (
    /\.pyi?$|\.pyw$/i.test(importerRelPath) &&
    !raw.startsWith(".") &&
    !raw.includes("/") &&
    /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(raw)
  ) {
    const pyBase = raw.replace(/\./g, "/")
    push(pyBase)
    for (const ext of PROBE_SUFFIXES) if (ext === ".py" || ext === ".pyi") push(pyBase + ext)
    for (const idx of INDEX_BASENAMES) if (idx === "__init__.py") push(`${pyBase}/${idx}`)
    return out
  }

  const dir = dirname(importerRelPath)
  let base: string | null = null
  if (raw === "." || raw === ".." || raw.startsWith("./") || raw.startsWith("../")) {
    base = dir === "" ? raw : `${dir}/${raw}`
  } else if (raw.startsWith("/")) {
    base = raw.slice(1)
  } else {
    // A quoted C include relative to the file, or a root-relative project path.
    // Both spellings occur; the header case is why this arm serves C at all.
    base = dir === "" ? raw : `${dir}/${raw}`
  }
  if (!base) return out
  push(base)
  // Extension substitution (ESM `.js` -> `.ts`).
  const dot = base.lastIndexOf(".")
  const slash = base.lastIndexOf("/")
  if (dot > slash && dot > 0) {
    const ext = base.slice(dot).toLowerCase()
    const siblings = JS_EXT_SIBLINGS[ext]
    if (siblings) for (const sib of siblings) push(base.slice(0, dot) + sib)
  }
  // Probe suffixes for an extensionless specifier.
  for (const ext of PROBE_SUFFIXES) if (ext) push(base + ext)
  // Directory index files.
  for (const idx of INDEX_BASENAMES) push(`${base}/${idx}`)
  return out
}

const JS_EXT_SIBLINGS: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".mts", ".cts", ".jsx", ".mjs", ".cjs", ".js"],
  ".mjs": [".mts", ".ts", ".mjs"],
  ".cjs": [".cts", ".ts", ".cjs"],
  ".jsx": [".tsx", ".jsx"],
}

const PROBE_SUFFIXES = [
  "", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
  ".h", ".hpp", ".hh", ".hxx", ".c", ".cc", ".cpp", ".cxx",
  ".py", ".go", ".rs", ".java", ".kt", ".scala", ".rb", ".php", ".cs", ".swift", ".m", ".mm",
]

const INDEX_BASENAMES = ["index.ts", "index.tsx", "index.js", "index.jsx", "index.mjs", "index.cjs", "mod.rs", "__init__.py"]

function dirname(p: string): string {
  const i = p.lastIndexOf("/")
  return i < 0 ? "" : p.slice(0, i)
}

function normalizeSegments(p: string): string {
  const parts = p.replace(/\\/g, "/").split("/")
  const stack: string[] = []
  for (const part of parts) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (stack.length === 0) return ""
      stack.pop()
      continue
    }
    stack.push(part)
  }
  return stack.join("/")
}

/**
 * LANGUAGE FAMILY, as a SQL expression — the SAME expression the rest of the
 * indexer uses. Kept in this module so the evidence pass cannot drift from the
 * pipeline about what a language family is; a divergence here would mark a
 * `.tsx` import of a `.ts` module cross-language, which is the defect the
 * collapse exists to prevent.
 */
const LANG_FAMILY_SF = `CASE lower(sf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(sf.language) END`
const LANG_FAMILY_TF = `CASE lower(tf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(tf.language) END`

/** The JS/TS alias family in JS, matching `LANG_FAMILY_SF`/`TF` above. Used by the
 *  same-package JVM arm, which must not treat a `.kt` file and a `.java` file as the
 *  same family (they are distinct families in the evidence pass even though they share
 *  the JVM package namespace). */
function familyOf(language: string): string {
  const l = language.toLowerCase()
  if (l === "tsx" || l === "mts" || l === "cts") return "typescript"
  if (l === "jsx" || l === "mjs" || l === "cjs") return "javascript"
  return l
}

/**
 * The declared-absence text both `bb_health` and `bb_cross_language` use when the
 * phase did not run. One string, one place: "unavailable" must read the same on
 * every surface, or it is not a declaration.
 */
export const CROSS_LANGUAGE_UNAVAILABLE_REASON =
  "unavailable: the cross-language phase failed or has not run for this project — a zero here would mean 'could not compute', not 'none exist'"

/** The `brain_project_meta` key the phase outcome is persisted under. */
export const CROSS_LANGUAGE_PHASE_META_KEY = "last_cross_language_phase"

/**
 * Read the last recorded cross-language phase outcome for a project.
 *
 * Returns `null` when the store has no record at all — which is NOT the same as
 * "the phase succeeded with zero facts", and callers must not collapse the two.
 */
export function readCrossLanguagePhaseOutcome(
  rawDb: RawDb,
  projectId: string,
): {
  outcome: "ok" | "failed" | "skipped"
  reason: string | null
  at: number | null
  totalFlagged: number | null
  /** XLNG-012: the project-wide language-conflict census the phase ALREADY computed.
   *  Null when the record predates the field — a store written by an older build
   *  measured it but did not persist it, and reporting a fresh count would mean
   *  re-scanning the relationship table on every read (measured 12.6–26.4 s on the
   *  reference store for exactly this number). The reader declares it null rather
   *  than paying that. */
  languageConflicts: number | null
} | null {
  try {
    const row = rawDb
      .prepare(`SELECT value FROM brain_project_meta WHERE project_id = ? AND key = ?`)
      .get(projectId, CROSS_LANGUAGE_PHASE_META_KEY) as { value: string | null } | undefined
    if (!row?.value) return null
    const parsed = JSON.parse(row.value) as {
      outcome?: string
      reason?: string | null
      at?: number
      totalFlagged?: number
      languageConflicts?: number
    }
    const outcome = parsed.outcome === "failed" ? "failed" : parsed.outcome === "skipped" ? "skipped" : "ok"
    return {
      outcome,
      reason: parsed.reason ?? null,
      at: typeof parsed.at === "number" ? parsed.at : null,
      totalFlagged: typeof parsed.totalFlagged === "number" ? parsed.totalFlagged : null,
      languageConflicts: typeof parsed.languageConflicts === "number" ? parsed.languageConflicts : null,
    }
  } catch {
    return null
  }
}

/** Persist the phase outcome so the read surfaces can declare absence. */
export function writeCrossLanguagePhaseOutcome(
  rawDb: RawDb,
  projectId: string,
  outcome: CrossLanguageEvidenceOutcome | { unavailable: string } | { skipped: string },
): void {
  const failed = "unavailable" in outcome && typeof outcome.unavailable === "string" && outcome.unavailable.length > 0
  const skipped = "skipped" in outcome
  const value = JSON.stringify({
    outcome: failed ? "failed" : skipped ? "skipped" : "ok",
    reason: failed ? (outcome as { unavailable: string }).unavailable : skipped ? (outcome as { skipped: string }).skipped : null,
    at: Date.now(),
    ...(failed || skipped
      ? {}
      : {
          totalFlagged: (outcome as CrossLanguageEvidenceOutcome).totalFlagged ?? 0,
          // XLNG-012: persist the language-conflict census the phase had to compute
          // anyway. Every read surface that wants "N boundary edges project-wide"
          // otherwise re-derives it with a project-wide scan of the relationship
          // table — measured 12.6 s (family-aware) to 26.4 s (raw labels) per CALL
          // on the reference store. The phase already pays it once per index run;
          // it must be recorded, not recomputed per question.
          languageConflicts: (outcome as CrossLanguageEvidenceOutcome).languageConflicts ?? 0,
        }),
  })
  try {
    rawDb
      .prepare(
        `INSERT INTO brain_project_meta (project_id, key, value, time_updated)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value, time_updated = excluded.time_updated`,
      )
      .run(projectId, CROSS_LANGUAGE_PHASE_META_KEY, value, Date.now())
  } catch (err: any) {
    log.warn("could not record cross-language phase outcome", { error: err?.message })
  }
}

