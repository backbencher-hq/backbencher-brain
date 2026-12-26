// ─────────────────────────────────────────────────────────────────────────────
// IMPORT-PROVABLE REBIND — a true fact the store already holds and nobody read.
//
// THE DEFECT. A file writes `import { get, set } from './get-set'` and later calls
// `get(mom, 'Month')`. The import IS recorded and IS resolved: `brain_import`
// carries `imported_name = 'get'` with
// `resolved_symbol_id = <project>:src/lib/moment/get-set.js:get:19`. Beside it the
// `calls`/`uses` rows for `get` sit unbound, because the name-resolution pass never
// consults the file's own resolved import table. Measured on four corpora
// (validation/js-lane/part2.py): 18 moment + 18 express + 0 lodash rows in exactly
// this shape.
//
//   moment src/lib/moment/add-subtract.js:1   `import { get, set } from './get-set';`
//                                     :47    `setMonth(mom, get(mom, 'Month') + …)`
//       brain_import.resolved_symbol_id  ->  src/lib/moment/get-set.js:get:19
//
//   express test/acceptance/auth.js:1   `var app = require('../../examples/auth')`
//           examples/auth/index.js:12   `var app = module.exports = express();`
//
// WHY THIS IS EVIDENCE AND NOT INFERENCE. The lead's first refinement: bind from the
// store's EXISTING resolved import fact, not by re-deriving reachability from paths.
// That distinction is the difference between reading a recorded fact and repeating a
// guess. `brain_import.resolved_symbol_id` is written by the import resolver, which
// already did the path arithmetic AND the export lookup; re-doing either here would
// be a second, weaker opinion that could disagree with the first. So this pass reads
// `resolved_symbol_id` and nothing else.
//
// I checked whether the `imports` RELATIONSHIP row could carry it instead, and it
// cannot: for `get` in add-subtract.js the `imports` row is UNRESOLVED while the
// `brain_import` row beside it carries the exact symbol id. The relationship table
// and the import table disagree, and the import table is the one that knows. (An
// earlier claim of mine — that "the store already resolves the imports row" — was
// wrong about which table; the fact is real but it lives in brain_import.)
//
// THE THREE CONDITIONS, each checkable:
//
//   1. EXACTLY ONE RESOLVED IMPORT of that name into that file. "Exactly one" is
//      load-bearing: two imported modules both exporting the name means the bare
//      reference is genuinely ambiguous and must stay unresolved. This is the same
//      guard that makes applyJsSameFilePreference safe, and it is why neither pass
//      can pick arbitrarily.
//
//   2. THE TARGET IS THAT IMPORT'S RESOLVED SYMBOL — not a name match, not a file
//      match. We bind the exact symbol id the import resolver recorded.
//
//   3. THE IMPORT IS NOT SHADOWED BY A LOCAL DECLARATION. If the file also declares
//      the name at its own top level, lexical scope says the LOCAL wins and this pass
//      must not bind the import. That case belongs to applyJsSameFilePreference, and
//      the two passes must not fight over it.
//
// WHAT THIS PASS DOES NOT DO. It does not touch member calls (`a.b()` — `b` is not a
// lexical name), `exports` rows (their target is the RECEIVING module's binding), or
// `contains` (a declaration fact). It also never invents a target: if the import
// resolver recorded no symbol id, there is no fact and the row stays unbound.
// ─────────────────────────────────────────────────────────────────────────────

/** Marker written into `metadata.bindingPolicy` when this pass binds a row. */
export const JS_IMPORT_PROVABLE_POLICY = "rebound-js-import-provable"

/**
 * Does the row's `metadata.calleeExpression` carry a RECEIVER (`o.get(...)`)?
 *
 * The JS analyzer reduces a member callee to its LEAF in `target_external`, so the dotted-target
 * test above cannot see a member call. The receiver is recorded on `metadata.calleeExpression`
 * (the analyzer writes `calleeExpression: fullCallee` at emission). A member access is not a
 * lexical lookup and no import of the leaf can decide it (JA-B02, 2026-12-26).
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

export type JsImportProvableRebindResult = {
  /** Rows examined: unbound reference rows whose source file can be determined. */
  scanned: number
  /** Bound to the symbol the file's own resolved import recorded. */
  rebound: number
  /** Left alone: more than one resolved import of that name into the file. */
  ambiguous: number
  /** Left alone: no resolved import of that name exists (or it resolved nothing). */
  noExport: number
  /** Left alone: the file declares the name itself, so the import is shadowed. */
  shadowedByLocal: number
  /** Rebind counts by relationship type. */
  byType: Record<string, number>
}

/** Row ids carry the source in two shapes; format A is unambiguous. */
const ROW_ID_FILE = /^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$/

/**
 * The file a row id spells, or null.
 *
 * Format B (`:rel:<sourceSymbolId>:<path>:<qualified tail>`) is matched against the
 * project's REAL file list rather than regex-parsed: the tail has no fixed shape, so a
 * lazy capture takes half the path. A path that is not a real file cannot be a real
 * source file, so this cannot invent one.
 */
export function jsImportRowSourceFile(
  rowId: string,
  knownPaths: Iterable<string>,
): string | null {
  const m = ROW_ID_FILE.exec(rowId || "")
  if (m) return m[1]
  if (!rowId) return null
  // Build the path index ONCE per `knownPaths` iterable instead of scanning
  // every path for every row. The previous shape was O(rows x files): 159,449
  // format-B rows x 6,822 paths on this repository's store, measured as a
  // 237 s gap in the resolution phase.
  //
  // The original predicate is `rowId.endsWith(p) || rowId.includes(":" + p)`.
  // That is: p is a suffix of rowId, OR p starts immediately after some colon.
  // Both are answered by testing the path-set at those offsets for each path
  // LENGTH present in the set — O(#path lengths × #colons), independent of the
  // 6,822 file count. Longest match wins, as before.
  const idx = knownPathIndex(knownPaths)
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
const knownPathIndexCache = new WeakMap<object, { set: Set<string>; lengths: number[] }>()
function knownPathIndex(knownPaths: Iterable<string>): { set: Set<string>; lengths: number[] } {
  let hit: { set: Set<string>; lengths: number[] } | undefined
  if (typeof knownPaths === "object" && knownPaths !== null) {
    hit = knownPathIndexCache.get(knownPaths)
    if (hit) return hit
  }
  const set = new Set<string>()
  for (const p of knownPaths) {
    const s = String(p)
    if (s) set.add(s)
  }
  const lengths = Array.from(new Set(Array.from(set, (s) => s.length))).sort((a, b) => b - a)
  const out = { set, lengths }
  if (typeof knownPaths === "object" && knownPaths !== null) knownPathIndexCache.set(knownPaths, out)
  return out
}

/** Relationship types whose target is a REFERENCE to a name the file must resolve. */
const REFERENCE_TYPES = "('calls','uses','instantiates','references')"

/**
 * Apply the import-provable rebind.
 *
 * @param rawDb  a better-sqlite3 handle (or a Bun sqlite handle exposing `.prepare`).
 * @param projectId the project whose rows to repair.
 */
export function applyJsImportProvableRebind(
  rawDb: any,
  projectId: string,
): JsImportProvableRebindResult {
  const out: JsImportProvableRebindResult = {
    scanned: 0,
    rebound: 0,
    ambiguous: 0,
    noExport: 0,
    shadowedByLocal: 0,
    byType: {},
  }

  // ── file id <-> path, so a row id can be turned back into a file ──
  const pathByFileId = new Map<string, string>()
  const fileIdByPath = new Map<string, string>()
  for (const f of rawDb
    .prepare(`SELECT id, relative_path AS p FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]) {
    pathByFileId.set(String(f.id), String(f.p))
    fileIdByPath.set(String(f.p), String(f.id))
  }
  if (fileIdByPath.size === 0) return out
  const knownPaths = Array.from(fileIdByPath.keys())

  // ── THE EVIDENCE: every RESOLVED import, keyed (file, local name) ──
  //
  // `imported_as` is the local spelling when the import renames (`{a as b}`), else the
  // imported name is the local spelling. Both spellings can be the one a bare
  // reference uses, so both are keys — and a name that resolves through BOTH keys to
  // DIFFERENT symbols is exactly the ambiguity the guard must catch.
  const resolvedByName = new Map<string, Array<{ fileId: string; symbolId: string }>>()
  const noteResolved = (fileId: string, local: string, symbolId: string) => {
    if (!fileId || !local || !symbolId) return
    const key = fileId + "\u0000" + local
    const arr = resolvedByName.get(key) ?? []
    arr.push({ fileId, symbolId })
    resolvedByName.set(key, arr)
  }
  for (const r of rawDb
    .prepare(
      `SELECT file_id AS f, imported_name AS n, imported_as AS a,
              resolved_symbol_id AS rs
         FROM brain_import
        WHERE project_id = ? AND resolved_symbol_id IS NOT NULL`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.f)
    const rs = String(r.rs)
    const as = String(r.a ?? "")
    const n = String(r.n ?? "")
    if (as) noteResolved(fid, as, rs)
    // a module specifier or a dotted path is not a local name
    if (n && !n.startsWith(".") && !n.includes("/") && !n.includes(":")) {
      noteResolved(fid, n, rs)
    }
  }

  // ── names each file declares ITSELF, to detect shadowing ──
  const localDecls = new Map<string, Set<string>>()
  for (const s of rawDb
    .prepare(
      `SELECT s.name AS name, s.file_id AS f FROM brain_symbol s WHERE s.project_id = ?`,
    )
    .all(projectId) as any[]) {
    const set = localDecls.get(String(s.f)) ?? new Set<string>()
    set.add(String(s.name))
    localDecls.set(String(s.f), set)
  }

  // ── THE POPULATION: unbound reference rows with a bare target spelling ──
  //
  // Restricted to rows that carry a withdrawal reason OR were never bound at all. The
  // pass only ever ADDS a binding backed by a recorded fact, so it cannot make an
  // unresolved row worse.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS t, r.target_external AS te,
              r.metadata AS md
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.relationship_type IN ${REFERENCE_TYPES}
          AND r.target_symbol_id IS NULL
          AND r.target_external IS NOT NULL
          AND r.target_external != ''`,
    )
    .all(projectId) as any[]

  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN ? = ? THEN 0 ELSE 1 END,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', '${JS_IMPORT_PROVABLE_POLICY}',
              '$.bindingBasis', 'js-resolved-import',
              '$.importProvable', json_object('via', ?))
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  const symbolFile = rawDb.prepare(
    `SELECT file_id AS f FROM brain_symbol WHERE id = ? AND project_id = ?`,
  )

  for (const r of rows) {
    const srcPath = jsImportRowSourceFile(String(r.id ?? ""), knownPaths)
    if (!srcPath) continue
    const srcFileId = fileIdByPath.get(srcPath)
    if (!srcFileId) continue
    out.scanned++

    // A bare lexical name only. A dotted spelling is a member call: `b` in `a.b()` is
    // not looked up in this file's scope, so no import of `b` can decide it. The analyzer
    // writes only the LEAF into `target_external` (`o.get('x')` -> `get`), so the dotted
    // test on the target cannot fire; the receiver is on `metadata.calleeExpression` and a
    // row that carries one is NOT a bare reference (JA-B02, 2026-12-26).
    const name = String(r.te ?? "")
    if (!name || name.includes(".") || name.includes(":")) continue
    if (calleeCarriesReceiver(r.md)) continue

    const hits = resolvedByName.get(srcFileId + "\u0000" + name)
    if (!hits || hits.length === 0) {
      out.noExport++
      continue
    }
    // CONDITION 1 — exactly one resolved import. Two means the bare reference is
    // ambiguous and picking one would be the guess this campaign forbids.
    const distinct = new Set(hits.map((h) => h.symbolId))
    if (distinct.size > 1) {
      out.ambiguous++
      continue
    }
    // CONDITION 3 — a local declaration shadows the import; that is the other pass's case.
    if (localDecls.get(srcFileId)?.has(name)) {
      out.shadowedByLocal++
      continue
    }
    const symbolId = hits[0].symbolId
    const tgt = symbolFile.get(symbolId, projectId)
    if (!tgt) {
      out.noExport++ // the recorded symbol is not in this project: not a fact we can use
      continue
    }
    // CONDITION 2 — bind the exact symbol the import resolver recorded.
    const tgtFileId = String(tgt.f)
    bind.run(symbolId, tgtFileId, srcFileId, name, r.id, projectId)
    out.rebound++
    const t = String(r.t)
    out.byType[t] = (out.byType[t] ?? 0) + 1
  }

  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI — GATED. A guard module that runs top-level CLI code kills the indexer at
// IMPORT TIME: the importing process never reaches its own logic, it prints a usage
// error and exits. `require.main` is undefined under ESM, so both shapes are checked.
// ─────────────────────────────────────────────────────────────────────────────
if (
  typeof require !== "undefined" &&
  typeof module !== "undefined" &&
  require.main === module
) {
  const [dbPath, projectId] = process.argv.slice(2)
  if (!dbPath || !projectId) {
    console.error("usage: tsx src/ast/js-import-provable-rebind.ts <brain.db> <projectId>")
    process.exit(2)
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Database = require("better-sqlite3")
  const db = new Database(dbPath)
  const res = applyJsImportProvableRebind(db, projectId)
  console.log(JSON.stringify(res, null, 1))
}
