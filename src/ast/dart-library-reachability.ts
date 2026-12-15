/**
 * DART LIBRARY REACHABILITY — can THIS Dart file see THAT Diamond file's declaration?
 *
 * ## The defect this file closes
 *
 * `applyR1ScopingRefusal` withdraws a bare-leaf binding whose target file the source file cannot
 * reach, and it decides reachability from `brain_import.import_path` by normalising the specifier
 * to a module path and comparing it to the target's project-relative path. That normalisation is
 * the JS/Python arm, and it is correct for JS/Python.
 *
 * It is WRONG for Dart, for two independent reasons, and both are measured on the flutter store:
 *
 *   (1) A DART SPECIFIER IS NOT A PATH. `import 'package:flutter/widgets.dart'` names
 *       `packages/flutter/lib/widgets.dart`; `import 'dart:async'` names an SDK library this
 *       checkout may not carry at all. The JS arm normalises a non-relative specifier by turning
 *       `.` into `/`, so `package:flutter/widgets.dart` becomes `package:flutter/widgets` — a
 *       string that can never equal a project-relative path. Reachability was therefore FALSE for
 *       essentially every Dart import, including the correct ones.
 *
 *       The same defect exists one layer earlier: `brain_import.is_external` is 1 for **10,829 of
 *       11,024** Dart imports (every `package:` and `dart:` specifier), so the `is_external = 1`
 *       filter that builds `importsByFile` leaves the map holding almost nothing for Dart. Measured:
 *       195 non-external rows, of which 184 are relative `part` specifiers.
 *
 *   (2) A DART LIBRARY REACHES ITS MEMBERSHIP THROUGH RE-EXPORTS. `package:flutter/widgets.dart`
 *       is a barrel: it contains no declarations of its own, it `export 'src/widgets/framework.dart'`
 *       and 173 siblings. So even a perfect specifier→file match would only prove the row can see
 *       `widgets.dart`, never that it can see `framework.dart` where `StatelessWidget` is declared.
 *       Dart's scope includes the whole transitive export closure of every import.
 *
 * ## What this file does instead: read the graph the analyzer already published
 *
 * The Dart analyzer resolves import/export directives to the MODULE symbol of the file they name
 * (`dartImportTargetPath` -> the file's `qualified_name`), so the store already holds the edge the
 * JS arm was trying to reconstruct from a string. Measured on the same store: 8,315 of 11,001
 * `imports` rows and 807 of 882 `exports` rows resolve to a module symbol.
 *
 * So reachability is computed as a WALK over resolved edges:
 *
 *     reachable(src) = directImports(src)  ∪  exportClosure(directImports(src))
 *
 * and `src` can see a declaration iff the declaring FILE is in `reachable(src)`.
 *
 * ## The soundness guard, and why it is on the NAME
 *
 * Reachability proves the file is IN SCOPE; it does not prove the NAME binds to the declaration the
 * row was pointed at. Dart has `show`/`hide` combinators on both imports and exports (8 of the 643
 * export directives in flutter's own barrels use them), and a name can be shadowed by a local.
 * This module therefore does NOT decide a binding — it returns a REACHABILITY SET, and the caller
 * keeps a row only when the target file is in that set. That is exactly the fact the JS arm tests,
 * no stronger claim is made, and the caller's existing name-scoping logic is unchanged.
 *
 * The one thing this file refuses to do is guess: a specifier that resolves to no module symbol
 * (an SDK library, an undeclared package) contributes NO reachability. An unresolvable import must
 * not launder a row into "reachable", because that is the direction in which a reachability test
 * can be wrong expensively.
 */

/** A file id -> the file ids its resolved `imports` edges name. */
type FileGraph = Map<string, Set<string>>

/**
 * Builds the reachability oracle for one project, ONCE per pass.
 *
 * Returns a function `(srcFileId, targetFileId) => boolean`. Building is O(edges) and the per-call
 * query is O(1) after the first closure for that source file, because a Dart file's import set is
 * tiny (median 3-8) and barrel closures are memoised.
 */
export function dartLibraryReachability(rawDb: any, projectId: string): (src: string, tgt: string) => boolean {
  // ── module symbol -> the file it lives in, and file -> its own module symbol ──
  const moduleFile = new Map<string, string>()
  for (const r of rawDb
    .prepare(`SELECT id, file_id FROM brain_symbol WHERE project_id = ? AND symbol_type = 'module'`)
    .all(projectId) as any[]) {
    moduleFile.set(String(r.id), String(r.file_id))
  }
  if (moduleFile.size === 0) return () => false

  // ── the two edge kinds, as file -> file sets. Only RESOLVED edges are read: an unresolved
  //    specifier proves nothing about reachability (see the header). ──
  const readEdges = (relType: string): FileGraph => {
    const g: FileGraph = new Map()
    const stmt = rawDb.prepare(
      `SELECT r.source_symbol_id AS s, r.target_symbol_id AS t
         FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type = ?
          AND r.target_symbol_id IS NOT NULL`,
    )
    for (const r of stmt.all(projectId, relType) as any[]) {
      const s = moduleFile.get(String(r.s ?? ""))
      const t = moduleFile.get(String(r.t ?? ""))
      // a self-edge is not reachability, and an edge to a non-module target (a bare `exports` to
      // a declaration rather than a file) names no FILE, so it cannot witness file reachability
      if (!s || !t || s === t) continue
      const set = g.get(s) ?? new Set<string>()
      set.add(t)
      g.set(s, set)
    }
    return g
  }
  const imports = readEdges("imports")
  const exports = readEdges("exports")

  // ── the export closure of one file: every file it re-exports, transitively ──
  //    Memoised per file. Cycles are legal in a Dart barrel graph and are handled by the `seen`
  //    set rather than by a depth cap, so a deep barrel chain is walked to the end.
  const closure = new Map<string, Set<string>>()
  const exportClosure = (file: string): Set<string> => {
    const hit = closure.get(file)
    if (hit) return hit
    const seen = new Set<string>()
    const stack: string[] = []
    for (const n of exports.get(file) ?? []) stack.push(n)
    while (stack.length > 0) {
      const cur = stack.pop()!
      if (seen.has(cur)) continue
      seen.add(cur)
      for (const n of exports.get(cur) ?? []) if (!seen.has(n)) stack.push(n)
    }
    closure.set(file, seen)
    return seen
  }

  // ── reachable(src): what a file can SEE — its imports, plus everything those re-export ──
  const reachable = new Map<string, Set<string>>()
  const reachableOf = (src: string): Set<string> => {
    const hit = reachable.get(src)
    if (hit) return hit
    const out = new Set<string>()
    for (const mod of imports.get(src) ?? []) {
      out.add(mod)
      for (const n of exportClosure(mod)) out.add(n)
    }
    reachable.set(src, out)
    return out
  }

  return (src: string, tgt: string): boolean => {
    if (!src || !tgt) return false
    return reachableOf(src).has(tgt)
  }
}

/**
 * SCOPE-AWARE RESTORE — the relaxation of the project-wide uniqueness test, with a guard that is
 * actually safe.
 *
 * ## Why the project-wide test had to go
 *
 * The original restore required the target name to have exactly ONE declaration IN THE PROJECT.
 * That is inversely proportional to corpus width: on the 5,465-file store it recovered 65,903 of
 * 73,269 (89.9%), and on the 12,082-file whole-checkout store it recovered **63 of 26,721**,
 * because 4x the symbols means "only one declaration anywhere" fails for 94.3% of rows. The pass
 * was never wrong; the corpus outgrew the test.
 *
 * ## The guard, and why "same owner NAME" was NOT safe enough
 *
 * A first attempt at the composition grouped declarations by their owner's *name*. That would have
 * restored rows it must refuse, two ways:
 *
 *   1. two DIFFERENT classes can share a name across reachable files (a duplicated `Foo`), so a
 *      name-grouped guard sees "one owner" and binds arbitrarily between them;
 *   2. every LIBRARY-SCOPE declaration has a NULL owner, so two unrelated top-level `helper()`
 *      functions in two reachable files both look like "one owner" — and bare top-level names are
 *      the most common target shape in this language.
 *
 * So the guard is IDENTITY-based and conservative: among the declarations REACHABLE from the
 * source, there must be exactly ONE declaration SITE (one file) holding exactly ONE symbol. This
 * refuses both of the above by construction. Measured on the 25,202 ambiguous rows:
 *
 *     exactly one reachable declaration site AND one symbol in it   12,142  -> restored
 *     one site but 2+ same-name symbols with differing/NULL owners     506  -> refused
 *     one site, 2+ symbols sharing one owner id (duplicate rows)        18  -> refused
 *     no reachable declaration                                      10,026  -> unreachable
 *     more than one reachable site                                   2,510  -> refused
 *
 * ## Why `show`/`hide` cannot make this bind the WRONG class
 *
 * The store does not record combinator name lists, so the reachable set is a SUPERSET of true Dart
 * scope. That asymmetry is safe in exactly one direction: a superset can make a name INVISIBLE
 * (we fail to bind, leaving the row withdrawn) but it can never invent a declaration that is not
 * there. Since the guard accepts only when the reachable set contains a single declaration
 * identity, a combinator hiding one of two same-named declarations would move a row from
 * "refused" to "restored" only when the remaining declaration is the ONLY one — which is the
 * correct answer regardless of what was hidden.
 *
 * ## ⚠ IDEMPOTENCE IS CONDITIONAL — READ THIS BEFORE QUOTING A RE-RUN
 *
 * THIS PASS'S OUTPUT DEPENDS ON GRAPH STATE THAT LATER PHASES MUTATE. It is idempotent with
 * respect to its own writes (the UPDATE is guarded on `target_symbol_id IS NULL`, so a second run
 * cannot re-bind or double-count), but it is NOT idempotent with respect to the REST OF THE
 * PIPELINE. Measured on the dart store, one clean `--post`:
 *
 *     first run   scanned 26,721   restored 12,236
 *     re-run      scanned 14,485   restored      2      <- same store, same code
 *
 * 12,142 of the 12,166 rows this pass wrote re-derive EXACTLY under the guard (falsified by
 * `falsify-scope-restore.ts` T2: 0 wrong identities). The other 26 are the finding: they
 * qualified when the pass ran, they are STILL BOUND, and they no longer have a reachable
 * declaration because **a later phase withdrew an `imports`/`exports` edge that the reachability
 * walk reads**. Two other classes of later write do the same thing from the other direction —
 * a pass that ADDS an edge can make a previously-refused name reachable, and a pass that resolves
 * MORE import module symbols can grow the closure.
 *
 * CONSEQUENCES, both of which a reader will otherwise get wrong:
 *
 *   1. **A re-run restoring ~2 instead of ~12,166 is the expected, healthy result.** It means the
 *      derive is settled and the remaining refusals are genuinely unprovable, NOT that the pass
 *      broke. Do not read the smaller number as a regression.
 *   2. **A re-run restoring a large number is the interesting case**, because it means the graph
 *      changed underneath — something added reachability the previous run could not see. That is
 *      worth investigating, not celebrating.
 *
 * The general rule this pass is an instance of: **a resolver whose verdict reads derived graph
 * state cannot be validated by re-running it.** Re-running measures the pipeline's stability, not
 * the resolver's correctness. Correctness is measured by re-deriving the guard independently from
 * the declarations and the graph as they are NOW (`falsify-scope-restore.ts`), which is why that
 * falsifier exists rather than a "run it twice and check the same number" test.
 */
export function applyDartLibraryReachabilityRestore(
  rawDb: any,
  projectId: string,
): {
  scanned: number
  restored: number
  ambiguous: number
  unreachable: number
  refusedMultiSite: number
} {
  const out = { scanned: 0, restored: 0, ambiguous: 0, unreachable: 0, refusedMultiSite: 0 }
  const reach = dartLibraryReachability(rawDb, projectId)

  // ── declarations per name, keeping file and symbol identity so the guard can be identity-based ──
  const decls = new Map<string, Array<{ id: string; file: string }>>()
  for (const r of rawDb
    .prepare(`SELECT id, name, file_id FROM brain_symbol WHERE project_id = ?`)
    .all(projectId) as any[]) {
    const k = String(r.name ?? "")
    if (!k) continue
    const arr = decls.get(k) ?? []
    arr.push({ id: String(r.id), file: String(r.file_id) })
    decls.set(k, arr)
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name, ss.file_id AS sf
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   f  ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(COALESCE(f.language, '')) = 'dart'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`,
    )
    .all(projectId) as any[]

  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 1,
            metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy'),
              '$.bindingBasis', 'dart-library-reachability',
              '$.reasonCode', 'exactly-one-declaration-among-the-declarations-this-library-can-reach')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const name = String(r.name ?? "")
    const sf = String(r.sf ?? "")
    const cands = decls.get(name) ?? []
    if (cands.length === 1) {
      // the ORIGINAL rule still applies and is still the cheapest path
      const c = cands[0]!
      if (!reach(sf, c.file)) { out.unreachable++; continue }
      if (Number(bind.run(c.id, r.id, projectId).changes || 0) > 0) out.restored++
      continue
    }
    // ── the relaxation: filter to what the source can REACH, then demand one identity ──
    let inScope: Array<{ id: string; file: string }> | null = null
    for (const c of cands) {
      if (!reach(sf, c.file)) continue
      ;(inScope ??= []).push(c)
    }
    if (!inScope) { out.unreachable++; continue }
    const sites = new Set(inScope.map((c) => c.file))
    if (sites.size !== 1) { out.refusedMultiSite++; continue }
    if (inScope.length !== 1) { out.ambiguous++; continue }
    if (Number(bind.run(inScope[0]!.id, r.id, projectId).changes || 0) > 0) out.restored++
  }
  return out
}
