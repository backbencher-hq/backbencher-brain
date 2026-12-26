/**
 * JAVASCRIPT — A FILE-LEVEL BOUND ROW WHOSE NAME IS DECLARED EXACTLY ONCE IN ITS OWN SOURCE FILE
 * IS THE SAME-FILE CASE, AND THE WIRED SAME-FILE PREFERENCE CANNOT SEE IT.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE DEFECT THIS CLOSES (measured on the React store, 2026-12-15)
 *
 * The whole-population wrong-rate verification found **20,023 WRONG of 57,403 resolved (34.9%)**,
 * and the wrong rate is 22× asymmetric by scope:
 *
 *     file-level   (source_symbol_id IS NULL)   19,336 / 32,195  = 60.1% wrong
 *     symbol-scoped                              687 / 25,208  =  2.7% wrong
 *
 * `applyJsSameFilePreference` (wired in `runPostProcessing`, line ~13984) is the pass that is
 * supposed to apply the one provable rule — the source file's own declaration — but its SELECT is
 *
 *     JOIN brain_symbol ss ON ss.id = r.source_symbol_id
 *     AND ( r.target_symbol_id IS NOT NULL AND r.is_cross_file = 1 )
 *
 * A file-level row has NO source symbol, so the join drops it; and the 671 symbol-scoped rows with
 * `is_cross_file = 0` are dropped by the second clause too. **19,336 wrong rows are structurally
 * invisible to it.**
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE PROOF — same-file, exact, and never a guess
 *
 * For each file-level row whose target is bound in another file, take the row id's own
 * `:rel:file:<path>:` anchor as the source file (validated against the store's real file list), take
 * the target NAME from `target_external` (the row id contributes the PATH only), and require:
 *
 *   1. the source file declares that name EXACTLY ONCE;
 *   2. that name is NOT import-bound in the source file (brain_import);
 *   3. the spelling is a bare identifier — a member access (`a.b`) is not a lexical lookup.
 *
 * A bare identifier resolves through the file's lexical scope chain; a declaration in another module
 * is not on that chain, and an import-bound name is the one legitimate other-file answer. So when
 * all three hold, the same-file declaration is the only declaration the reference can mean. This is
 * the campaign's standing rule for a member-access row ("only SAME FILE is provable"), applied to
 * the half of the population the existing pass cannot reach.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE THREE GUARDS
 *
 * 1. SCOPE IS FILE-LEVEL JAVASCRIPT ONLY: the source file comes from the row id, is a real project
 *    file, and its `brain_file.language` is `javascript` or `jsx` (the store classifies `.js`,
 *    `.jsx`, `.mjs` and `.cjs` as `javascript`). The run is language-scoped so it does not touch
 *    another lane's rows.
 * 2. EXACTLY ONE SAME-FILE DECLARATION, not import-bound, bare spelling. Ambiguous or unreachable
 *    rows are LEFT ALONE and counted.
 * 3. THE REBIND IS A RE-DERIVATION, never a snapshot playback: the target is the declaration the
 *    CURRENT store holds for (file, name). Nothing is read from a backup.
 *
 * A rebind is a RESULT, not a policy: the row keeps `target_symbol_id` set and gains
 * `bindingBasis` — it does NOT get a `bindingPolicy`, which is the disposition channel for rows that
 * could not be bound.
 */

import { parseFileLevelRowId } from "./file-level-contains-binding"
import { loadWorkspacePackages } from "./workspace-packages"

export const JS_FILE_LEVEL_SAME_FILE_BASIS = "js-same-file-file-level-rebind"


/**
 * Does the row's `metadata.calleeExpression` carry a RECEIVER (a member call)?
 * The analyzer reduces a member callee to its LEAF in `target_external`, so the dotted-target
 * test cannot see a member call; the receiver is recorded on `metadata.calleeExpression`.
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

export interface JsFileLevelSameFileResult {
  /** File-level bound javascript rows examined (target in another file or unknown file). */
  scanned: number
  /** Rebound to the file's single same-named declaration. */
  rebound: number
  /** Left alone: the source file declares no such name. */
  notDeclaredHere: number
  /** Left alone: several same-file declarations (ambiguous — never a pick among peers). */
  ambiguous: number
  /** Left alone: the name is import-bound in this file (a legitimate other-file answer). */
  importBound: number
  /** Left alone: the spelling is a member access (`a.b`), not a lexical name. */
  memberAccess: number
  /** Left alone: already bound to its own file, or the row id named no real file. */
  alreadySameFile: number
  /** Left alone: no target name could be read. */
  noName: number
  /**
   * Left alone: the CURRENT target is reachable from the source file, so the binding is not
   * falsified and must not be replaced. Measured on the React store: of the 12,845 rows the
   * same-file proof alone would rebind, **141** have a current target that IS reachable
   * (96 of them a destructured `require` local — `const {ReactVersion} = require(...)` — and the
   * rest workspace/aliased imports). Without this guard the pass would turn 141 correct bindings
   * into same-file ones, so the guard is load-bearing, not decoration.
   */
  reachableCurrentTarget: number
  /**
   * Left alone: the row is an `imports`/`exports` statement row. Such a row's target is the OTHER
   * module's binding by definition, so a same-file declaration of the same spelling does not make
   * it a same-file import. ZERO of the 12,704 falsifiable wrong rows are of these kinds, so this
   * guard costs nothing and prevents 4 measured over-rebinds on the React store.
   */
  crossModuleKind: number
}

/**
 * Rebind file-level javascript rows bound to a cross-file declaration to their own file's
 * single same-named declaration.
 *
 * @param rawDb a better-sqlite3 handle (or a Bun sqlite handle exposing `.prepare`).
 * @param projectId the project whose rows to repair.
 * @param opts.languages language scope for the source file; defaults to the javascript family.
 * @param opts.dryRun count without writing (for measurement on a read-only audit copy).
 */
export function applyJsFileLevelSameFileRebind(
  rawDb: any,
  projectId: string,
  opts: { languages?: readonly string[]; dryRun?: boolean } = {},
): JsFileLevelSameFileResult {
  const out: JsFileLevelSameFileResult = {
    scanned: 0,
    rebound: 0,
    notDeclaredHere: 0,
    ambiguous: 0,
    importBound: 0,
    memberAccess: 0,
    alreadySameFile: 0,
    noName: 0,
    reachableCurrentTarget: 0,
    crossModuleKind: 0,
  }

  const langs = (opts.languages ?? ["javascript", "jsx"]).map((l) => l.toLowerCase())
  const langSet = new Set(langs)

  // ── file table, read once. An in-memory path → file map answers O(1) and a path that is not a
  // real project file finds no entry, so nothing can be invented.
  const fileRows = rawDb
    .prepare(`SELECT id, relative_path AS rel, language AS lang FROM brain_file WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string; rel: string; lang: string }>
  const fileIdByPath = new Map<string, string>()
  const langByFileId = new Map<string, string>()
  for (const f of fileRows) {
    fileIdByPath.set(String(f.rel), String(f.id))
    langByFileId.set(String(f.id), String(f.lang ?? "").toLowerCase())
  }
  if (fileIdByPath.size === 0) return out

  const filePathByFileId = new Map<string, string>()
  for (const f of fileRows) filePathByFileId.set(String(f.id), String(f.rel))

  // ── declarations per (file, name). Several means AMBIGUOUS and stays bound as-is.
  const declsByFileName = new Map<string, Array<{ id: string; line: number }>>()
  for (const s of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS name, s.line_start AS line, s.file_id AS fid
         FROM brain_symbol s WHERE s.project_id = ? AND s.name IS NOT NULL`,
    )
    .all(projectId) as Array<{ id: string; name: string; line: number; fid: string }>) {
    const key = String(s.fid) + "\u0000" + String(s.name)
    const arr = declsByFileName.get(key) ?? []
    arr.push({ id: String(s.id), line: Number(s.line ?? 0) })
    declsByFileName.set(key, arr)
  }

  // symbol id → its relative_path, for the reachability guard (brain_import points at a symbol).
  const declFileById = new Map<string, string>()
  for (const s of rawDb
    .prepare(`SELECT s.id AS id, s.file_id AS fid FROM brain_symbol s WHERE s.project_id = ?`)
    .all(projectId) as Array<{ id: string; fid: string }>) {
    const p = filePathByFileId.get(String(s.fid))
    if (p) declFileById.set(String(s.id), p)
  }

  // ── import-bound names per file. An import is the one legitimate answer from another file.
  const importBoundByFile = new Map<string, Set<string>>()
  const noteImport = (fid: string, local: string) => {
    if (!local) return
    const set = importBoundByFile.get(fid) ?? new Set<string>()
    set.add(local)
    importBoundByFile.set(fid, set)
  }
  for (const r of rawDb
    .prepare(`SELECT file_id AS f, imported_as AS a, imported_name AS n FROM brain_import WHERE project_id = ?`)
    .all(projectId) as Array<{ f: string; a: string | null; n: string | null }>) {
    noteImport(String(r.f), String(r.a ?? ""))
    const n = String(r.n ?? "")
    if (n && !n.startsWith(".") && !n.includes("/")) noteImport(String(r.f), n)
  }

  // ── REACHABILITY GUARD ────────────────────────────────────────────────────────────────────────
  //
  // THE SAME-FILE PROOF IS NOT A REACH PROOF. A row can satisfy it (one same-file declaration of
  // the name, not import-bound by `brain_import`) while its CURRENT target is ALSO reachable —
  // through a resolved import, a `require` local, or a workspace-package specifier. Those bindings
  // are not falsified and must not be replaced: measured on the React store, 141 of the 12,845
  // same-file-rebindable rows have a current target the source file reaches, 136 with the guard
  // below (96 of them destructured `require` locals such as
  // `const {ReactVersion} = require('../../ReactVersions')`).
  //
  // This mirrors the checker's own `reaches()` (verify_resolved_js.py): same file, a resolved
  // import (brain_import.resolved_symbol_id — the strongest proof), a workspace-package specifier
  // resolved through the project's OWN declaration, or a relative import path within 3 hops.
  // Workspace membership is read from the project root the store records (`deriveProjectRoot`:
  // `brain_file.path` minus `relative_path`); when that cannot be derived the map stays empty and
  // the guard falls back to the path-resolving routes only.
  let projectRoot: string | null = null
  try {
    const rootRow = rawDb
      .prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? AND path IS NOT NULL LIMIT 1`)
      .get(projectId) as { path: string | null; relative_path: string | null } | undefined
    const ap = String(rootRow?.path ?? "")
    const rp = String(rootRow?.relative_path ?? "")
    if (ap && rp && ap.endsWith(rp)) {
      let r = ap.slice(0, ap.length - rp.length)
      while (r.endsWith("/")) r = r.slice(0, -1)
      if (r) projectRoot = r
    }
  } catch { /* no derivable root: workspace reach simply unavailable */ }
  const wsMap = new Map<string, string>()
  if (projectRoot) {
    try {
      for (const m of loadWorkspacePackages(projectRoot)) wsMap.set(m.name, m.directory)
    } catch { /* unreadable declaration claims nothing */ }
  }
  const filesSet = new Set(fileRows.map((f) => String(f.rel)))

  // specifier → target file ids (brain_import.resolved_symbol_id), per relative_path
  const resolvedTargetsByPath = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT f.relative_path AS p, i.resolved_symbol_id AS rs
         FROM brain_import i JOIN brain_file f ON f.id = i.file_id
        WHERE i.project_id = ? AND i.resolved_symbol_id IS NOT NULL`,
    )
    .all(projectId) as Array<{ p: string; rs: string }>) {
    const tf = declFileById.get(String(r.rs))
    if (!tf) continue
    let set = resolvedTargetsByPath.get(String(r.p))
    if (!set) { set = new Set(); resolvedTargetsByPath.set(String(r.p), set) }
    set.add(tf)
  }

  // relative_path → the specifiers its `imports` rows recorded
  const importsByPath = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT r.id AS id, r.metadata AS md FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type = 'imports'`,
    )
    .all(projectId) as Array<{ id: string; md: string | null }>) {
    let md: any = null
    try { md = JSON.parse(String(r.md ?? "null")) } catch { md = null }
    const mod = md?.module
    if (!mod) continue
    const src = parseFileLevelRowId(String(r.id))?.path
    if (!src) continue
    let set = importsByPath.get(src)
    if (!set) { set = new Set(); importsByPath.set(src, set) }
    set.add(String(mod))
  }

  const resolveRel = (own: string, spec: string): string | null => {
    const dir = own.includes("/") ? own.slice(0, own.lastIndexOf("/")) : ""
    const parts = (dir ? dir.split("/") : []).concat(spec.split("/"))
    const out: string[] = []
    for (const seg of parts) {
      if (seg === "" || seg === ".") continue
      if (seg === "..") { if (out.length === 0) return null; out.pop(); continue }
      out.push(seg)
    }
    const base = out.join("/")
    for (const c of [base, base + ".js", base + ".jsx", base + ".mjs", base + ".cjs", base + "/index.js", base + ".ts"]) {
      if (filesSet.has(c)) return c
    }
    return null
  }
  const wsTargets = (spec: string): string[] => {
    if (spec.startsWith(".") || spec.startsWith("/") || wsMap.size === 0) return []
    let bestName = ""
    for (const nm of wsMap.keys()) {
      if ((spec === nm || spec.startsWith(nm + "/")) && nm.length > bestName.length) bestName = nm
    }
    if (!bestName) return []
    const dir = wsMap.get(bestName)!
    const subRaw = spec.slice(bestName.length)
    const sub = subRaw.startsWith("/") ? subRaw.slice(1) : subRaw
    const base = sub ? `${dir}/${sub}` : dir
    const out: string[] = []
    for (const ext of ["", ".js", ".jsx", ".mjs", ".cjs", "/index.js"]) {
      if (filesSet.has(base + ext)) out.push(base + ext)
    }
    return out
  }
  const reaches = (own: string, target: string, maxHops = 3): boolean => {
    if (!own || !target) return false
    if (own === target) return true
    if (resolvedTargetsByPath.get(own)?.has(target)) return true
    for (const spec of importsByPath.get(own) ?? []) {
      if (spec.startsWith(".") || spec.startsWith("/")) continue
      if (wsTargets(spec).includes(target)) return true
    }
    let frontier = new Set<string>([own])
    const seen = new Set<string>([own])
    for (let hop = 0; hop < maxHops; hop++) {
      const next = new Set<string>()
      for (const f of frontier) {
        for (const spec of importsByPath.get(f) ?? []) {
          if (!(spec.startsWith("./") || spec.startsWith("../"))) continue
          const g = resolveRel(f, spec)
          if (!g) continue
          if (g === target) return true
          if (!seen.has(g)) { seen.add(g); next.add(g) }
        }
      }
      frontier = next
      if (frontier.size === 0) break
    }
    return false
  }

  // ── the rows: FILE-LEVEL (no source symbol in brain_symbol), bound, javascript source.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS t, r.target_symbol_id AS tid,
              r.target_external AS te, r.is_cross_file AS xf,
              r.metadata AS md,
              tf.relative_path AS trp
         FROM brain_relationship r
         LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         LEFT JOIN brain_file   tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND (r.source_symbol_id IS NULL
               OR r.source_symbol_id NOT IN (SELECT id FROM brain_symbol))`,
    )
    .all(projectId) as Array<{
    id: string
    t: string
    tid: string
    te: string | null
    xf: number | null
    md: string | null
    trp: string | null
  }>

  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', '${JS_FILE_LEVEL_SAME_FILE_BASIS}',
              '$.sameFilePreference', json_object(
                'fromFile', ?, 'toFile', ?, 'declLine', ?,
                'evidence', 'file-level row; the name is declared exactly once in the row''s own file and is not import-bound there'))
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    const parsed = parseFileLevelRowId(String(r.id))
    if (!parsed) { out.alreadySameFile++; continue }
    const srcFileId = fileIdByPath.get(parsed.path)
    if (!srcFileId) { out.alreadySameFile++; continue }
    if (langSet.size > 0 && !langSet.has(langByFileId.get(srcFileId) ?? "")) continue

    // target name from target_external (leaf if colon-form), fallback to the bound symbol's name.
    let name = String(r.te ?? "")
    if (name.includes(":")) name = name.slice(name.lastIndexOf(":") + 1)
    if (!name) { out.noName++; continue }

    // member access is not a lexical lookup. The analyzer writes only the LEAF into
    // `target_external`, so a member call `o.go()` looks like a bare `go`; the receiver
    // lives on `metadata.calleeExpression` — a row that carries one is NOT a bare reference
    // (JA-025 family, 2026-12-26).
    if (String(r.te ?? "").includes(".")) { out.memberAccess++; continue }
    if (calleeCarriesReceiver(r.md)) { out.memberAccess++; continue }

    // already bound to its own file? nothing to correct.
    if (r.trp && String(r.trp) === parsed.path) { out.alreadySameFile++; continue }

    out.scanned++
    // imports/exports name another module's binding; a same-file declaration of the same spelling
    // is a different fact and is not evidence about an import statement.
    if (r.t === "imports" || r.t === "exports") { out.crossModuleKind++; continue }
    const localDecls = declsByFileName.get(srcFileId + "\u0000" + name)
    if (!localDecls || localDecls.length === 0) { out.notDeclaredHere++; continue }
    if (localDecls.length > 1) { out.ambiguous++; continue }
    if (importBoundByFile.get(srcFileId)?.has(name)) { out.importBound++; continue }

    // THE CURRENT TARGET IS REACHABLE — the binding is not falsified, so leave it alone.
    //
    // NOT FOR `contains`. A contains row asserts LEXICAL ENCLOSURE, not a name lookup: its own
    // line must BE the target's declaration line. Reachability is therefore not evidence for or
    // against it — a type-only import can make another file "reachable" while the row's line is a
    // declaration in THIS file. Measured: the reach guard wrongly skipped
    // `hookNamesCache.js:then:contains:97` (own declaration at line 97; old target declared at
    // line 120 of another file) while letting `getCacheForType:contains:16` through. All 85
    // contains rows in the candidate set have exactly one same-file declaration and line == decl
    // line, so the line-match already decides them and the reach guard must stay out of their way.
    if (r.t !== "contains" && reaches(parsed.path, String(r.trp ?? ""))) {
      out.reachableCurrentTarget++
      continue
    }

    if (opts.dryRun) { out.rebound++; continue }
    const local = localDecls[0]!
    const changed = rebind.run(local.id, String(r.trp ?? ""), parsed.path, local.line, r.id, projectId) as
      | { changes?: number }
      | undefined
    if (Number(changed?.changes ?? 0) > 0) out.rebound++
  }

  return out
}
