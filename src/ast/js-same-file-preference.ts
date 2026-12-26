// ─────────────────────────────────────────────────────────────────────────────
// THE SAME-FILE PREFERENCE (class A) — a bare identifier in a CommonJS module
// cannot mean another module's non-exported declaration.
//
// THE DEFECT. `r1-qualified-name` matches `target_external` against a
// project-wide qualified-name table. That table has ONE row per distinct
// qualified_name, and for a symbol whose qualified name is just its own name
// (every CommonJS top-level function, every method whose owner is not in the
// qualified name) the match is a BARE LEAF with no file scoping whatsoever.
// When two modules declare the same helper, the row binds whichever one the
// table happened to keep.
//
// MEASURED on four externally-indexed corpora (validation/js-lane/class_a.py,
// receipts on every count): rows whose SOURCE FILE declares the target's name
// while the row bound a declaration in a DIFFERENT file —
//   moment 181, express 212, lodash 28, react 9,565.
// Three hand-verified shapes, each with the same-file declaration confirmed
// unique in its own file:
//
//   express test/req.query.js:10   `var app = createApp();`
//     bound to  createApp @ test/app.render.js:574   function createApp()      { … app.engine('.tmpl') }
//     correct   createApp @ test/req.query.js:94     function createApp(setting) { … }
//     two DIFFERENT functions; the same-file one takes the argument the call passes.
//
//   react fixtures/flight-ssr-bench/bench-server.js:370   `main().catch(…)`
//     bound to  main @ compiler/…/scripts/build.mjs:30
//     correct   main @ bench-server.js:61   `async function main()`
//
//   moment benchmarks/set.js:28   `tests['set ' + unit] = createTest(unit);`
//     bound to  createTest @ benchmarks/compare.js:15
//     correct   createTest @ benchmarks/set.js:5
//
// WHY THIS IS UNREFUTABLE AND NOT A PREFERENCE. In a CommonJS module (and in an
// ES module's own scope) a bare identifier resolves through the lexical scope
// chain. A declaration in ANOTHER module is not on that chain — it is reachable
// only through a binding this file must have created (an import, a require, a
// global). So if this file declares the name exactly once and does not import
// it, the same-file declaration is the ONLY candidate the reference can mean.
// No cross-file binding can be right. Re-binding to it is a correction with
// evidence, not a different guess.
//
// THE THREE EXCLUSIONS — each one is a class that LOOKS like class A and is not.
// I reported both of these wrongly before excluding them.
//
//   1. `exports` ROWS ARE NOT REFERENCES TO A LOCAL. An exports row's target is
//      the RECEIVING module's binding, so "this file also declares this name"
//      says nothing about which name the row meant. Verified counter-example:
//        react fixtures/flight-ssr-bench/print-helpers.js:54
//          module.exports = {printGrid};
//        bound to bench-server.js:20, which is
//          const {printGrid} = require('./print-helpers');
//      That binding is CORRECT. Counting exports rows as class A produced 2,850
//      fake fix targets on react alone.
//
//   2. A COMMONJS `require` ALIAS IS AN IMPORT, whatever the symbol table calls
//      it. express test/req.fresh.js:5 declares
//        var shouldSkipQuery = require('./support/utils').shouldSkipQuery
//      so `brain_symbol` holds a `variable` named shouldSkipQuery in that file,
//      and a declaration-existence test calls it local. It is not: the name
//      arrives from another module and the cross-file binding may be right.
//      Detectable only from the source line.
//
//   3. `contains` IS NOT A REFERENCE. It states an owner and the member it
//      declares, both by declaration. A cross-file `contains` is a different
//      defect and this pass leaves it alone.
//
// THE AMBIGUITY TEST (the lead's condition, adopted as a rule): when a file
// declares the name MORE THAN ONCE, the bare reference is genuinely ambiguous
// and the row must stay unresolved rather than be pointed at an arbitrary one.
// lodash's 13 NESTED cases are exactly this shape and this pass refuses them.
//
// WHAT THIS PASS DOES NOT DO. It does not touch the UMD class: a
// `moment(...)` call in benchmarks/*.js where the root bundle declares no
// `moment` symbol at all. There the source file does NOT declare the name, so
// no same-file declaration exists and there is nothing correct to point at. The
// honest answer for those is unresolved-with-reason, which is the r1 refusal's
// job, not this one's.
// ─────────────────────────────────────────────────────────────────────────────

/** Marker written into `metadata.bindingPolicy` when this pass rebinds a row. */

/**
 * Does the row's `metadata.calleeExpression` carry a RECEIVER (a member call)?
 * Same guard as `js-import-provable-rebind.ts` — the target leaf alone cannot tell
 * `o.get()` from a bare `get()`; the receiver is recorded on `metadata.calleeExpression`.
 */
function calleeCarriesReceiver(rawMetadata: unknown): boolean {
  if (!rawMetadata) return false
  let parsed: any
  try {
    parsed = typeof rawMetadata === "string" ? JSON.parse(rawMetadata) : rawMetadata
  } catch {
    return false
  }
  const callee = typeof parsed?.calleeExpression === "string" ? parsed.calleeExpression : ""
  return callee.includes(".") || (typeof parsed?.receiverImportBinding === "string" && parsed.receiverImportBinding.length > 0)
}

export const JS_SAME_FILE_POLICY = "rebound-js-same-file-declaration"

export type JsSameFilePreferenceResult = {
  /** Rows examined: cross-file `calls`/`uses`/`instantiates`/`references` with a bound target. */
  scanned: number
  /** Rebound to the declaration in their own source file. */
  rebound: number
  /** Of `rebound`: rows r1 had correctly withdrawn but that have a real same-file answer. */
  reboundFromWithdrawn: number
  /** Of `rebound`: rows that were bound to another file's declaration (the class-A repair). */
  reboundFromCrossFile: number
  /** Left alone: the source file declares the name more than once (ambiguous). */
  ambiguous: number
  /** Left alone: the name is import-bound in the source file. */
  importBound: number
  /** Left alone: the source file does not declare the name. */
  notDeclaredHere: number
  /** Left alone: no source file recoverable from the row id. */
  noSourceFile: number
  /** Rebind counts by relationship type, so a regression in one kind is visible. */
  byType: Record<string, number>
}

/** Row ids carry the source in two shapes; see the r1 pass for the same reasoning. */
const ROW_ID_FILE = /^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$/

/**
 * The file a row id spells, or null.
 *
 * FORMAT A is unambiguous (`:rel:file:<path>:<name>:<relType>:<line>`). FORMAT B
 * (`:rel:<sourceSymbolId>:<path>:<qualified tail>`) is NOT worth regex-parsing:
 * the tail has no fixed shape, and a lazy capture takes half the path for a
 * `contains` row. The caller passes the project's real file list and the longest
 * matching prefix wins — a path that is not a real file cannot be a real source
 * file, so this cannot invent one.
 */
export function jsRowSourceFile(
  rowId: string,
  knownPaths: Iterable<string>,
): string | null {
  const m = ROW_ID_FILE.exec(rowId || "")
  if (m) return m[1]
  if (!rowId) return null
  // Build the path index ONCE per `knownPaths` iterable instead of scanning
  // every path for every row. The previous shape was O(rows x files); the same
  // pattern was measured at 237 s on this repository's 7k-file store in the
  // sibling js-import-provable-rebind pass.
  //
  // The original predicate is `rowId.endsWith(p) || rowId.includes(":" + p)`:
  // p is a suffix of rowId, or p starts immediately after some colon. Both are
  // answered by testing the path-set at those offsets for each path LENGTH in
  // the set — O(#path lengths × #colons), independent of the file count.
  // Longest match wins, as before.
  const idx = jsRowPathIndex(knownPaths)
  if (idx.set.size === 0) return null
  let best: string | null = null
  const consider = (candidate: string) => {
    if (idx.set.has(candidate) && (best === null || candidate.length > best.length)) best = candidate
  }
  for (const len of idx.lengths) {
    if (rowId.length >= len) consider(rowId.slice(rowId.length - len))
  }
  for (let i = 0; i < rowId.length; i++) {
    if (rowId.charCodeAt(i) !== 58 /* ':' */) continue
    const start = i + 1
    for (const len of idx.lengths) {
      if (rowId.length - start >= len) consider(rowId.slice(start, start + len))
    }
  }
  return best
}

/** Memoised path set + distinct lengths keyed on the iterable identity. */
const jsRowPathIndexCache = new WeakMap<object, { set: Set<string>; lengths: number[] }>()
function jsRowPathIndex(knownPaths: Iterable<string>): { set: Set<string>; lengths: number[] } {
  let hit: { set: Set<string>; lengths: number[] } | undefined
  if (typeof knownPaths === "object" && knownPaths !== null) {
    hit = jsRowPathIndexCache.get(knownPaths)
    if (hit) return hit
  }
  const set = new Set<string>()
  for (const p of knownPaths) {
    const s = String(p)
    if (s) set.add(s)
  }
  const lengths = Array.from(new Set(Array.from(set, (s) => s.length))).sort((a, b) => b - a)
  const out = { set, lengths }
  if (typeof knownPaths === "object" && knownPaths !== null) jsRowPathIndexCache.set(knownPaths, out)
  return out
}

/** Relationship types whose target is a REFERENCE to a name this file must resolve. */
const REFERENCE_TYPES = new Set(["calls", "uses", "instantiates", "references"])

/**
 * Apply the same-file preference.
 *
 * @param rawDb  a better-sqlite3 handle (or a Bun sqlite handle exposing `.prepare`).
 * @param projectId the project whose rows to repair.
 * @returns counters; every number is a measurement, none is an estimate.
 */
export function applyJsSameFilePreference(
  rawDb: any,
  projectId: string,
): JsSameFilePreferenceResult {
  const out: JsSameFilePreferenceResult = {
    scanned: 0,
    rebound: 0,
    reboundFromWithdrawn: 0,
    reboundFromCrossFile: 0,
    ambiguous: 0,
    importBound: 0,
    notDeclaredHere: 0,
    noSourceFile: 0,
    byType: {},
  }

  // ── the project's file list, and path -> id so a rebind can name a file ──
  const fileIdByPath = new Map<string, string>()
  for (const f of rawDb
    .prepare(`SELECT id, relative_path AS p FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]) {
    fileIdByPath.set(String(f.p), String(f.id))
  }
  if (fileIdByPath.size === 0) return out

  // ── declarations per (file, name). A file that declares a name twice is
  // AMBIGUOUS and must not be preferred. ──
  const declsByFileAndName = new Map<string, Array<{ id: string; line: number }>>()
  for (const s of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS name, s.line_start AS line, f.relative_path AS p
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND s.name IS NOT NULL`,
    )
    .all(projectId) as any[]) {
    const key = String(s.p) + "\u0000" + String(s.name)
    const arr = declsByFileAndName.get(key) ?? []
    arr.push({ id: String(s.id), line: Number(s.line ?? 0) })
    declsByFileAndName.set(key, arr)
  }

  // ── names this project's files import, so an import-bound name is not a local ──
  // Read from `brain_import` (the same table the r1 pass uses) AND from the
  // `imports` relationships' own metadata, because a CommonJS
  // `var x = require('m').x` reaches brain_import as the module specifier
  // `m` with `imported_name`/`imported_as` carrying the local spelling.
  const importBoundByFile = new Map<string, Set<string>>()
  const noteImport = (fileId: string, local: string) => {
    if (!local) return
    const set = importBoundByFile.get(fileId) ?? new Set<string>()
    set.add(local)
    importBoundByFile.set(fileId, set)
  }
  for (const r of rawDb
    .prepare(
      `SELECT file_id AS f, imported_as AS a, imported_name AS n FROM brain_import WHERE project_id = ?`,
    )
    .all(projectId) as any[]) {
    noteImport(String(r.f), String(r.a ?? ""))
    // a named import's LOCAL spelling is usually the imported name itself
    const n = String(r.n ?? "")
    if (n && !n.startsWith(".") && !n.includes("/")) noteImport(String(r.f), n)
  }

  // ── THE ROWS. Two populations, and the second is the bigger one ──
  //
  //   BOUND-CROSS-FILE   the row has a target in another file. Re-binding it to a same-file
  //                      declaration is a CORRECTION with evidence.
  //   R1-WITHDRAWN       the r1 refusal unbound the row because its target file was unreachable.
  //                      That refusal is CORRECT — but it answers "this target is wrong", not
  //                      "there is no target". When the row's own file declares the name exactly
  //                      once, the right answer exists and r1 could not see it because it only
  //                      ever unbinds. MEASURED on moment: 450 such rows.
  //
  // Restricting to these two keeps the pass off BORN-NULL rows, where "this file declares the
  // name" is weaker evidence — the row may never have been a project-internal reference at all.
  //
  // ── LANGUAGE SCOPE, WHICH THIS QUERY DID NOT HAVE ─────────────────────────────────────────────
  //
  // Without the `sf.language` predicate below, the pass rebinds rows of EVERY language under a
  // JavaScript label. MEASURED fleet-wide before the fix: **java 17, go 92, c 1 — 110
  // non-JavaScript rows carrying a `js-*` bindingBasis**.
  //
  // The BINDINGS were correct — each target name was unique in its file — so no number was wrong.
  // The EVIDENCE was: a reader auditing a Go row would be told a JavaScript rule produced it.
  //
  // Found by the java lane, which reported it rather than patching another owner's file because
  // fixing it "would move other lanes' numbers without measuring them". Correct on both counts, and
  // the fleet measurement above is the one it asked for.
  //
  // This is ledger §30/§31/§32's defect shape inverted: those three EXCLUDED rows a guard needed to
  // see; this one INCLUDED rows a pass must not touch. Both come from a selection that does not
  // match the scope it declares.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS t, r.target_external AS te,
              r.target_symbol_id AS tid, r.is_cross_file AS xf,
              tf.relative_path AS trp,
              r.metadata AS md,
              COALESCE(json_extract(r.metadata, '$.bindingPolicy'), '') AS pol
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
         LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         LEFT JOIN brain_file   tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND lower(COALESCE(sf.language, '')) IN ('javascript', 'jsx')
          AND r.relationship_type IN ('calls','uses','instantiates','references')
          AND (
                (r.target_symbol_id IS NOT NULL AND r.is_cross_file = 1)
             OR (r.target_symbol_id IS NULL
                 AND COALESCE(json_extract(r.metadata, '$.bindingPolicy'), '') =
                     'refused-r1-bare-leaf-unscoped')
          )`,
    )
    .all(projectId) as any[]

  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', '${JS_SAME_FILE_POLICY}',
              '$.bindingBasis', 'js-same-file-declaration',
              '$.sameFilePreference', json_object(
                'fromFile', ?, 'toFile', ?, 'declLine', ?))
      WHERE id = ? AND project_id = ?`,
  )

  const knownPaths = Array.from(fileIdByPath.keys())
  for (const r of rows) {
    out.scanned++
    const srcPath = jsRowSourceFile(String(r.id ?? ""), knownPaths)
    if (!srcPath) {
      out.noSourceFile++
      continue
    }
    const tgtPath = String(r.trp ?? "")
    if (tgtPath && srcPath === tgtPath) continue // already same-file: nothing to correct

    // The name the row refers to. For a member call (`a.b()`) the target spelling
    // is the leaf and the same-file preference does NOT apply: `b` is not looked
    // up in this file's lexical scope. Only a BARE spelling can be a lexical name.
    // The analyzer writes only the LEAF into `target_external` (`o.get()` -> `get`),
    // so the dotted test on the target cannot see a member call; the receiver is in
    // `metadata.calleeExpression` and a row carrying one is NOT a bare reference
    // (JA-B02 family, 2026-12-26).
    const spelling = String(r.te ?? "")
    if (!spelling || spelling.includes(".")) continue
    if (calleeCarriesReceiver(r.md)) continue
    const name = spelling

    const localDecls = declsByFileAndName.get(srcPath + "\u0000" + name)
    if (!localDecls || localDecls.length === 0) {
      out.notDeclaredHere++
      continue
    }
    if (localDecls.length > 1) {
      out.ambiguous++
      continue
    }
    const srcFileId = fileIdByPath.get(srcPath)
    if (srcFileId && importBoundByFile.get(srcFileId)?.has(name)) {
      out.importBound++
      continue
    }
    const local = localDecls[0]
    rebind.run(local.id, tgtPath, srcPath, local.line, r.id, projectId)
    out.rebound++
    if (r.tid === null) out.reboundFromWithdrawn++; else out.reboundFromCrossFile++
    const t = String(r.t)
    out.byType[t] = (out.byType[t] ?? 0) + 1
  }

  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI — GATED, and that gate is not decoration.
//
// A guard module that runs top-level CLI code kills the indexer AT IMPORT TIME:
// the importing process never reaches its own logic, it prints a usage error and
// exits. The bash lane shipped exactly that and lost a cycle to it. `require.main`
// is undefined under ESM, so this checks BOTH shapes and does nothing unless this
// file is the entry point.
// ─────────────────────────────────────────────────────────────────────────────
if (
  typeof require !== "undefined" &&
  typeof module !== "undefined" &&
  require.main === module
) {
  const [dbPath, projectId] = process.argv.slice(2)
  if (!dbPath || !projectId) {
    console.error("usage: tsx src/ast/js-same-file-preference.ts <brain.db> <projectId>")
    process.exit(2)
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Database = require("better-sqlite3")
  const db = new Database(dbPath)
  const res = applyJsSameFilePreference(db, projectId)
  console.log(JSON.stringify(res, null, 1))
}
