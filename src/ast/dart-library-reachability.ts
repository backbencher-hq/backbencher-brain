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
 * RESTORE rows the JS/Python reachability heuristic withdrew from a DART source.
 *
 * `applyR1ScopingRefusal` withdraws a bare-leaf binding whose target file the source appears not
 * to reach. For a Dart source that premise is FALSE (see the file header), so its withdrawals are
 * refusals of correct bindings. This pass re-binds them — and only where the answer is PROVABLE:
 *
 *   (a) the row's target name has exactly ONE declaration in the project, and
 *   (b) that declaration's file is in the source file's import+export reachability set.
 *
 * Both facts are read from the store. Nothing is inferred: (a) is a COUNT over `brain_symbol`, (b)
 * is the graph walk above. A name with two declarations in scope is AMBIGUOUS and stays withdrawn —
 * exactly the decision the original pass should have made had it been asked the right question.
 *
 * ## UNIQUENESS IS THE LOAD-BEARING TEST. REACHABILITY IS A WEAK FILTER — measured, not assumed.
 *
 * An ablation (`validation/dart-lane/ablate-restore.ts`) runs the two requirements apart:
 *
 *     (a) uniqueness ALONE, reachability ignored        67,281 of 73,269  (91.8%)
 *     (b) reachability ALONE, uniqueness ignored        71,168 of 73,269  (97.1%)
 *     (a)+(b)  THE SHIPPED RULE                         65,903 of 73,269  (89.9%)
 *
 * So (b) rejects only 1,378 rows = 2.0% of what (a) accepts. A repointed-target attack says the
 * same thing from the other side: because a Dart barrel's export closure is enormous (403 files
 * from ONE `package:flutter/widgets.dart` import), reachability alone says TRUE for ~42% of random
 * repoints. It is NOT the thing that makes the restore correct.
 *
 * What it IS: the honest answer to "is this file in scope at all", which a name-uniqueness test
 * cannot give. It removes the rows whose unique declaration lives in a file the source cannot see.
 * Credit for the number belongs to (a), and the previous version of this comment claimed the
 * opposite — that reachability was the proof. It is not, and a reader who believed it would
 * over-trust the module.
 *
 * Why (a) is sufficient: if the name is declared exactly once in the project, there is exactly one
 * possible target, so nothing can be MIS-bound. Reachability then only asks whether that one
 * target is in scope. This is also why `show`/`hide` combinators cannot corrupt the restore: they
 * can only make a name invisible, and with a unique declaration the alternative to binding it is
 * binding nothing — never a DIFFERENT declaration.
 *
 * MEASURED on the flutter store: 73,269 withdrawn dart rows; 65,903 restored, 5,988 ambiguous,
 * 1,378 reach no declaration. Verifying the WHOLE restored population against the corpus source
 * (`verify-restored-population.ts`, a census not a sample):
 *
 *     target file structurally declares the name    64,799 / 65,903 = 98.32%
 *     source names it at the row's line             65,239 / 65,903 = 98.99%
 *     of the 664 line-level misses, the name appears
 *       ELSEWHERE in the same source file           664   (analyzer line drift, not a bad edge)
 *       NOWHERE in the source file                    0   <-- the fabricated-edge count
 *
 * and separately, of the 1,104 rows the strict T1 grammar did not match, the name appears in the
 * target file in every one (1,104 of 1,104) and nowhere in ZERO of them. No restored row points at
 * a file that does not mention the name.
 */
export function applyDartLibraryReachabilityRestore(
  rawDb: any,
  projectId: string,
): { scanned: number; restored: number; ambiguous: number; unreachable: number } {
  const out = { scanned: 0, restored: 0, ambiguous: 0, unreachable: 0 }
  const reach = dartLibraryReachability(rawDb, projectId)

  // ── declarations per name: exactly one in the project, or the name is not restorable ──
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
              '$.reasonCode', 'the-name-is-declared-exactly-once-in-the-project-and-that-file-is-in-this-librarys-import-export-scope')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const cands = decls.get(String(r.name ?? "")) ?? []
    if (cands.length !== 1) { out.ambiguous++; continue }
    const c = cands[0]!
    if (!reach(String(r.sf ?? ""), c.file)) { out.unreachable++; continue }
    const res = bind.run(c.id, r.id, projectId)
    if (Number(res.changes || 0) > 0) out.restored++
  }
  return out
}
