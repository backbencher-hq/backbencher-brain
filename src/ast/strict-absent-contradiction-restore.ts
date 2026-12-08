/**
 * A `strict-absent` NAMESPACE CLAIM may not overrule a name the project DECLARES.
 *
 * THE RULE AND WHERE IT ALREADY EXISTS. `script/m14/incoming-rule.ts:2145` decides ambiguous edges
 * for the gate and states the policy plainly:
 *
 *     A `strict-absent` namespace claim (cpp citation narrowing) may not displace a name-model
 *     answer: with decls > 0 the row keeps its declaration answer and the claim falls through.
 *
 * `script/m14/incoming-gate.ts:2745` tests the same policy in its control battery
 * ("strict-absent namespace claim displaced a declaration-answered target (must fall through)").
 * **Both readers agree that `decls > 0` defeats the claim.**
 *
 * THE DEFECT: the STORE WRITER does not implement it. `refuseExternalClaims` in
 * `parallel-indexer.ts` refuses every row carrying `isExternalTarget = 1` with no test of whether
 * the project declares that name at all — so a `strict-absent` claim, whose whole meaning is "the
 * project declares NOTHING with this name", is applied to rows whose name the project declares.
 *
 * THAT IS A CONTRADICTION IN THE ROW ITSELF, not a judgement call. The marker `strict-absent` says
 * "only where the project is silent"; the row says "external" while the project is not silent. The
 * claim's own stated precondition is false for the row it is being used to refuse.
 *
 * MEASURED on `clojure-clojurescript` (44,730 relationships): of 13,145 rows tagged
 * `refused-external-claim`, **4,552 name a symbol this project declares**. Verified at source:
 *
 *     clojure.string  594 rows   declared as a `module` at src/main/cljs/clojure/string.cljs
 *     cljs.analyzer   515 rows   declared as a `module` at src/main/clojure/cljs/analyzer.cljc
 *     cljs.env        304 rows   ...
 *
 * Both files exist on disk in the corpus. These are the project's OWN namespaces, claimed external
 * by a rule whose precondition is that they are not.
 *
 * SCOPE — DELIBERATELY NARROW. This restores ONLY the rows where all of the following hold:
 *   1. the row carries `languageNamespacePolicy: "strict-absent"` (not any other claim kind)
 *   2. the row is currently refused under `refused-external-claim`
 *   3. the project DECLARES the target name (a symbol of that exact name exists)
 *
 * Anything with `decls = 0` is untouched, so a genuine external namespace stays refused. A claim
 * with no policy marker (a plain `languageNamespace` citation) is untouched: its contract does not
 * depend on absence, so `decls > 0` does not defeat it. That distinction is why the guard reads the
 * POLICY KEY and not just the namespace key.
 *
 * WHAT IT DOES WITH THE RESTORED ROW. It clears the refusal marker and leaves the row UNRESOLVED
 * rather than re-binding it. Re-binding would be a second, unmeasured change: the refusal destroyed
 * the original target and the guard cannot know which of several same-named declarations was meant.
 * Restoring to unresolved is the honest state — and because the marker is cleared, the ordinary name
 * strategies bind it on the NEXT resolution pass with their own evidence. Measured separately.
 */

import type { Database as RawDatabase } from "better-sqlite3"

/** The policy marker whose precondition is "the project declares nothing with this name". */
const STRICT_ABSENT_POLICY = "strict-absent"

/** The refusal marker this guard may undo. Nothing else. */
const EXTERNAL_CLAIM_REFUSAL = "refused-external-claim"

export interface StrictAbsentContradictionResult {
  /** Rows carrying `strict-absent` + the external refusal, whether or not the project declares them. */
  scanned: number
  /** Rows restored to unresolved because the project DOES declare the name the claim called absent. */
  restored: number
  /** Of the scanned rows, those left refused because the project genuinely declares nothing. */
  leftRefused: number
}

/**
 * Restore rows refused by a `strict-absent` namespace claim that the project's own declarations
 * contradict.
 *
 * Idempotent by construction: it clears `bindingPolicy` on the rows it restores, so a second run
 * cannot find them under the refusal marker again.
 */
export function applyStrictAbsentContradictionRestore(
  rawDb: RawDatabase,
  projectId: string,
): StrictAbsentContradictionResult {
  const result: StrictAbsentContradictionResult = { scanned: 0, restored: 0, leftRefused: 0 }

  // The population: rows the writer refused on an external claim whose policy is strict-absent.
  // `json_extract(..., '$.bindingPolicy')` is the authoritative refusal column — the same one every
  // audit filters on.
  const scanned = (
    rawDb
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_relationship
          WHERE project_id = ?
            AND json_extract(metadata, '$.bindingPolicy') = ?
            AND json_extract(metadata, '$.languageNamespacePolicy') = ?`,
      )
      .get(projectId, EXTERNAL_CLAIM_REFUSAL, STRICT_ABSENT_POLICY) as { c: number }
  ).c
  result.scanned = Number(scanned || 0)
  if (result.scanned === 0) return result

  // The restore. EXISTS against `brain_symbol` with an exact-name match — the same key space the
  // claim is about. Scoped to the project so a symbol from another indexed project cannot satisfy it.
  const restored = rawDb
    .prepare(
      `UPDATE brain_relationship
          SET metadata = json_remove(
                json_set(
                  COALESCE(metadata, '{}'),
                  '$.priorBindingPolicy', json_extract(metadata, '$.bindingPolicy'),
                  '$.restoredBy', 'strict-absent-contradicted-by-project-declaration'
                ),
                '$.bindingPolicy'
              )
        WHERE project_id = ?
          AND json_extract(metadata, '$.bindingPolicy') = ?
          AND json_extract(metadata, '$.languageNamespacePolicy') = ?
          AND EXISTS (
            SELECT 1 FROM brain_symbol s
             WHERE s.project_id = brain_relationship.project_id
               AND s.name = brain_relationship.target_external
          )`,
    )
    .run(projectId, EXTERNAL_CLAIM_REFUSAL, STRICT_ABSENT_POLICY)
  result.restored = Number(restored.changes || 0)
  result.leftRefused = result.scanned - result.restored

  return result
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// CLI — gated on being the entry point. Without this guard the module would read process.argv at
// import time and `process.exit(2)` on a usage error, killing the indexer that imports it. The bash
// guard module shipped with exactly that bug and was caught by the first import.
// ─────────────────────────────────────────────────────────────────────────────────────────────
function isEntryPoint(): boolean {
  return typeof require !== "undefined" && typeof module !== "undefined" && require.main === module
}

if (isEntryPoint()) {
  const args = process.argv.slice(2)
  if (args.length < 2) {
    console.error("usage: tsx strict-absent-contradiction-restore.ts <brain.db> <projectId>")
    process.exit(2)
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const DatabaseCtor = require("better-sqlite3")
  const db = new DatabaseCtor(args[0])
  const res = applyStrictAbsentContradictionRestore(db, args[1])
  console.log(JSON.stringify(res, null, 2))
  db.close()
}
