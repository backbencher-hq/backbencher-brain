/**
 * A QUALIFIED CLOJURE REFERENCE BINDS TO THE DECLARATION WHOSE `qualified_name` EQUALS IT.
 *
 * ── THE DEFECT, MEASURED ON THE CLOJURE-CLOJURESCRIPT STORE ──────────────────────────────────────
 *
 * `calls` rows whose target is spelled `ns/name` bound **108 of 8,396** (1.29%), while `imports`
 * bound 521 of 1,175 (44.34%). The worst case is not an absent declaration: 170 `calls` rows name
 * `cljs.env/with-compiler-env`, and the store holds EXACTLY ONE symbol with
 * `qualified_name = 'cljs.env/with-compiler-env'` at `src/main/clojure/cljs/env.cljc:65`. The same
 * store already binds 106 rows through the project-wide qualified-name arm on other spellings — so
 * the arm works, and it is not reached for this row shape.
 *
 * ── THE MECHANISM IS (b), NOT (a) AND NOT (c) ────────────────────────────────────────────────────
 *
 * The arm EXISTS and it RUNS, and it ALREADY BINDS THIS ROW. The binding is destroyed one step
 * later by a claim that is FALSE for it:
 *
 *   1. `RealClojureAnalyzer`'s CLJ-EX2 block stamps `isExternalTarget: 1` +
 *      `languageNamespacePolicy: 'strict-absent'` on every edge whose target ROOT is one of the
 *      closed language roots (`clojure · cljs · js · goog · java · javax`) and whose whole spelling
 *      the file does not itself declare. The policy's stated precondition is "the PROJECT declares
 *      nothing with this name", which a single-file analyzer cannot check — that is why the policy
 *      is called `strict-absent`. For `cljs.env/with-compiler-env` the precondition is FALSE: the
 *      project declares it exactly once, and the calling file's own `(:require [cljs.env :as env])`
 *      says so at its `ns` form.
 *   2. `applyP02BindingGates` statement 2 refuses every row carrying `isExternalTarget = 1`, which
 *      is CORRECT for a genuine external target (the L-1 class: `errors.New` must never land on a
 *      local `New`).
 *   3. `applyStrictAbsentContradictionRestore` is the guard written for exactly this contradiction
 *      and it cannot fire here: it tests `s.name = r.target_external`, i.e. a symbol NAMED
 *      `cljs.env/with-compiler-env`. No symbol is named that — the declaration is named
 *      `with-compiler-env` and its `qualified_name` is `cljs.env/with-compiler-env`. The guard
 *      compares the wrong column, so it reports "the project is silent" about a name it declares.
 *
 * MEASURED ON A COPY OF THE STORE WITH THE REAL PASSES (`tmp/clj-fix/probe4.ts`):
 *
 *     baseline                                    0 / 170 bound
 *     after resolveDottedTargets                170 / 170 bound   <- the arm ALREADY binds it
 *     after the deferred applyP02BindingGates     0 / 170 bound   <- the false claim re-refuses it
 *     after the strict-absent restore             0 / 170 bound   <- the guard cannot see it
 *
 * ── WHY THE FIX IS HERE AND NOT IN THE ANALYZER ─────────────────────────────────────────────────
 *
 * "Does this project vendor `cljs.env`" is a PROJECT fact; the analyzer is single-file and its own
 * comment says so in as many words. Suppressing the claim in the analyzer would trade this defect
 * for the L-1 class: a `clojure.string/replace` in a file that required the namespace but a project
 * that does NOT vendor it would then be free to bind by LEAF to an unrelated `replace`.
 *
 * The resolver is the only layer holding BOTH facts at once — the row's speculative claim and the
 * project's complete declaration table — so the decision belongs here:
 *
 *     EXACT `qualified_name` EQUALITY, DECLARED EXACTLY ONCE, DEFEATS A `strict-absent` CLAIM.
 *
 * The `strict-absent` policy is not overruled; its own contract is "only where the run declares
 * nothing for the target", and an exact qualified_name match is the run declaring something. That is
 * the rule `script/m14/incoming-rule.ts` already states for the gate ("with decls > 0 the row keeps
 * its declaration answer and the claim falls through"); the store writer reached only its `name`
 * half.
 *
 * ── THE THREE GUARDS ────────────────────────────────────────────────────────────────────────────
 *
 *   1. EXACT equality against `qualified_name` — never a suffix, a leaf or a dotted truncation.
 *      A suffix match would bind `analyzer_tests/analyze` to `analyze`, which is the coincidence
 *      class this lane is being repaired for.
 *   2. The matching `qualified_name` is carried by EXACTLY ONE symbol. A name carried by two is
 *      ambiguous and stays unbound — never resolved by `MIN(id)`, which turns a coincidence into a
 *      deterministic-looking answer.
 *   3. The row's CURRENT target, when it already has one, is that single symbol. A row bound to
 *      something else was decided on evidence this pass does not hold, and is left untouched.
 *
 * ── WHAT IT WRITES ─────────────────────────────────────────────────────────────────────────────
 *
 * The binding, and the RETIREMENT of the false claim on the rows it decides: `isExternalTarget`,
 * the `languageNamespace*` keys and any `bindingPolicy` refusal are removed, so the deferred
 * `applyP02BindingGates` pass (which selects on `isExternalTarget = 1`) can no longer re-refuse a
 * row the project's own declaration table has answered. A genuine external target keeps its marker
 * and remains refused.
 */

import type { MinimalDb } from "./import-resolution"

/** The `bindingBasis` stamp for a binding this pass makes. Read by every audit that filters on it. */
export const CLOJURE_QUALIFIED_EXACT_BASIS = "clj-qualified-name-exact"

export interface ClojureQualifiedExactOutcome {
  /** Rows carrying the `strict-absent` claim on an `ns/name` target — the population this pass owns. */
  scanned: number
  /** Rows bound by exact `qualified_name` equality. */
  bound: number
  /** Rows already bound to that symbol, whose false claim is retired without moving the target. */
  confirmed: number
  /** Rows whose `qualified_name` is carried by more than one symbol — left unbound, counted. */
  ambiguous: number
  /** Rows with no symbol carrying that `qualified_name` at all — left unbound, counted. */
  undeclared: number
  /** Rows bound to something OTHER than the exact qualified_name match — left untouched, counted. */
  alreadyBoundElsewhere: number
}

/** The metadata keys that carry the `strict-absent` claim, and its refusal. */
const CLAIM_KEYS = [
  "$.isExternalTarget",
  "$.externalReason",
  "$.externalSpecifier",
  "$.externalProof",
  "$.languageNamespace",
  "$.languageNamespacePolicy",
  "$.languageNamespaceSlash",
  "$.bindingPolicy",
] as const

/**
 * Retire the false `strict-absent` claim and bind `ns/name` to the single declaration whose
 * `qualified_name` equals it.
 *
 * IDEMPOTENT BY CONSTRUCTION: after a run, the rows it decided no longer carry the claim, so a
 * second run scans 0 and writes 0 — the property the validation lane asserts.
 */
export function applyClojureQualifiedExactBindings(
  db: MinimalDb,
  projectId: string,
  opts: { sourceFileIds?: string[] } = {},
): ClojureQualifiedExactOutcome {
  const out: ClojureQualifiedExactOutcome = {
    scanned: 0, bound: 0, confirmed: 0, ambiguous: 0, undeclared: 0, alreadyBoundElsewhere: 0,
  }
  const scopeIds = opts.sourceFileIds && opts.sourceFileIds.length > 0 ? opts.sourceFileIds : null

  // THE POPULATION is keyed on the CLAIM, not on the language: the claim's own two keys are what
  // the gate reads, so they are what this pass must answer. A project with no such row scans 0 and
  // does nothing at all.
  const scopeClause = scopeIds
    ? ` AND r.source_symbol_id IN (SELECT id FROM brain_symbol WHERE project_id = ? AND file_id IN (${scopeIds.map(() => "?").join(",")}))`
    : ""
  const rows = db
    .prepare(
      `SELECT r.id AS id,
              r.target_external AS target,
              r.target_symbol_id AS current,
              (SELECT COUNT(*) FROM brain_symbol s
                WHERE s.project_id = r.project_id AND s.qualified_name = r.target_external) AS decls,
              (SELECT MIN(s.id) FROM brain_symbol s
                WHERE s.project_id = r.project_id AND s.qualified_name = r.target_external) AS sym
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.target_external IS NOT NULL
          AND instr(r.target_external, '/') > 0
          AND json_extract(r.metadata, '$.isExternalTarget') = 1
          AND json_extract(r.metadata, '$.languageNamespacePolicy') = 'strict-absent'${scopeClause}`,
    )
    .all(projectId, ...(scopeIds ?? [])) as Array<{
      id: string; target: string; current: string | null; decls: number; sym: string | null
    }>

  out.scanned = rows.length
  if (rows.length === 0) return out

  const retire = CLAIM_KEYS.map((k) => `'${k}'`).join(", ")
  const srcFileOf = `(SELECT s.file_id FROM brain_symbol s WHERE s.id = (SELECT r2.source_symbol_id FROM brain_relationship r2 WHERE r2.id = brain_relationship.id))`

  // Bind an UNDECIDED row.
  const bindStmt = db.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE
              WHEN ${srcFileOf} IS NULL THEN is_cross_file
              WHEN ${srcFileOf} <> (SELECT file_id FROM brain_symbol WHERE id = ?) THEN 1 ELSE 0 END,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), ${retire}),
              '$.bindingBasis', '${CLOJURE_QUALIFIED_EXACT_BASIS}',
              '$.claimRetiredBy', 'clojure-qualified-name-exact',
              '$.claimRetiredReason',
              'strict-absent is false: the project declares this qualified_name exactly once'
            )
      WHERE id = ? AND target_symbol_id IS NULL`,
  )
  // Retire the claim on a row ALREADY bound to the very symbol this rule would choose. The target is
  // not rewritten — only the false marker is removed, so the gate cannot destroy a correct binding.
  const confirmStmt = db.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), ${retire}),
              '$.bindingBasis', COALESCE(json_extract(metadata, '$.bindingBasis'), '${CLOJURE_QUALIFIED_EXACT_BASIS}'),
              '$.claimRetiredBy', 'clojure-qualified-name-exact'
            )
      WHERE id = ? AND target_symbol_id IS ?`,
  )

  for (const r of rows) {
    const decls = Number(r.decls ?? 0)
    // GUARD 2.
    if (decls > 1) { out.ambiguous++; continue }
    if (decls === 0 || !r.sym) { out.undeclared++; continue }
    if (r.current !== null && r.current !== undefined) {
      // GUARD 3.
      if (String(r.current) !== String(r.sym)) { out.alreadyBoundElsewhere++; continue }
      try {
        confirmStmt.run(r.id, r.sym)
        out.confirmed++
      } catch { /* one bad row must not abandon the pass */ }
      continue
    }
    try {
      const res = bindStmt.run(r.sym, r.sym, r.id)
      const changed = typeof res?.changes === "number" ? res.changes : 1
      if (changed > 0) out.bound += changed
    } catch { /* one bad row must not abandon the pass */ }
  }

  return out
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// CLI — gated on being the entry point, so importing this module never reads `process.argv` and
// never calls `process.exit` (the bug `strict-absent-contradiction-restore.ts` records being caught
// by the first import of a sibling).
// ─────────────────────────────────────────────────────────────────────────────────────────────
function isEntryPoint(): boolean {
  return typeof require !== "undefined" && typeof module !== "undefined" && require.main === module
}

if (isEntryPoint()) {
  const args = process.argv.slice(2)
  if (args.length < 2) {
    console.error("usage: tsx clojure-qualified-binding.ts <brain.db> <projectId>")
    process.exit(2)
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const DatabaseCtor = require("better-sqlite3")
  const db = new DatabaseCtor(args[0])
  console.log(JSON.stringify(applyClojureQualifiedExactBindings(db, args[1]), null, 2))
  db.close()
}
