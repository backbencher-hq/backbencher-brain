// Author: Muhammad Ishaq Khan
//
// SWIFT ROUND-12 — NARROW, SOUNDNESS-BOUNDED MODULE-SCOPE PASS (store-side, no filesystem).
//
// The round-11 `applySwiftModuleScopeRestore` re-bound 4,651 rows by name uniqueness over the
// whole Swift module. Name uniqueness over a flat namespace is necessary but NOT sufficient: a
// bare leaf with one declaration of that name somewhere in the module can still be a MEMBER
// ACCESS (receiver.leaf) whose receiver is a local value, an expression, or an imported type —
// or a cross-module reference whose target is not visible, or a name that collides with a
// declaration in the source file. Measured on the shipped restore (4,621 bound rows):
//
//   - 3,283 bind a NESTED target (member declaration whose `source_text` is indented) while the
//     edge's own line writes the leaf qualified (all occurrences preceded by `.`) or mixed; of
//     these, 710 also fail the module/visibility audit (675 target internal/private from another
//     module without `@testable`, 23 same-module private/fileprivate cross-file, 12 ... — see
//     SWIFT-CERTIFICATION-RECONCILIATION.md §5 for the exact split).
//   - only ~1,101 bound rows survive the store-only soundness rule below (top-level target,
//     valid visibility for the source module, kind-compatible, not a member-access line).
//
// THIS PASS DOES TWO THINGS, AND ONLY THESE TWO:
//   1. WITHDRAW every existing `bindingBasis='swift-module-scope'` bind that fails the soundness
//      rule, returning it to the GAP (bindingPolicy absent, reasonCode states the failed class).
//   2. BIND the unbound `refused-r1-bare-leaf-unscoped` Swift rows that ARE provable under the
//      narrow rule: the row's own source line writes the leaf BARE, the source file does not
//      declare a symbol of that name, and the leaf has EXACTLY ONE visible top-level declaration
//      in the Swift modules the source file can see (its own module plus, where the store's
//      imports show an import of `Alamofire`, Alamofire's public/open top-level declarations).
//
// DETERMINISTIC, IDEMPOTENT, NO FILESYSTEM: every fact is read from `brain_file`,
// `brain_symbol`, `brain_import`, `brain_relationship`. The target's top-level-ness is read from
// its `source_text` first character (column 0), which was checked to agree with the corpus
// column-0 test on 4,621/4,621 shipped rows.
//
// KNOWN CONSERVATISM (store-only): `brain_import` records `@testable import Alamofire` exactly like
// a plain `import Alamofire` (no testable flag in the store; 45 test files import Alamofire and 17
// of them write `@testable` in the corpus). Cross-module `internal` targets are therefore treated
// as NOT visible even where the corpus has `@testable` — the pass under-binds rather than
// over-binds. The reason string on `module-visibility-invalid` is intentionally the same class for
// both cases; reading `@testable` would need the file text (outside this pass's facts).

export interface SwiftRound12Outcome {
  scannedBound: number
  keptBound: number
  withdrawnBound: number
  scannedUnbound: number
  bound: number
  disposedDecorates: number
  leftUnbound: number
  reasonCounts: Record<string, number>
}

interface SymRow {
  id: string
  name: string
  symbolType: string
  lineStart: number | null
  lineEnd: number | null
  visibility: string | null
  sourceText: string | null
  fileId: string
  relPath: string
}

interface FileRow {
  id: string
  relPath: string
  language: string | null
}

const R12_BASIS = "swift-module-scope-r12"
const R12_REASON =
  "swift-module-scope-narrow: the row's own line writes the leaf BARE, the source file declares no symbol of that name, and the leaf has exactly one visible top-level declaration in the modules the source file can see"

function moduleOf(p: string): string {
  if (p.startsWith("Source/")) return "Alamofire"
  if (p.startsWith("Tests/")) return "AlamofireTests"
  if (p.startsWith("Example/")) return "Example"
  if (p.startsWith("watchOS Example/")) return "watchOSExample"
  return "manifest"
}

function isTopLevel(sourceText: string | null): boolean {
  if (!sourceText) return false
  const first = sourceText[0]
  if (first === " " || first === "\t" || first === "\r" || first === "\n") return false
  const t = sourceText.trimStart()
  if (t.startsWith("//") || t.startsWith("/*") || t.startsWith("*")) return false
  return true
}

type OccShape = "none" | "bare" | "all-qual" | "mixed"

function occShape(line: string | null, leaf: string): OccShape {
  if (line === null || !leaf) return "none"
  const esc = leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const re = new RegExp(`(?<![A-Za-z0-9_])${esc}(?![A-Za-z0-9_])`, "g")
  const pres: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) {
    pres.push(m.index > 0 ? line[m.index - 1]! : " ")
    if (m.index === re.lastIndex) re.lastIndex++
  }
  if (pres.length === 0) return "none"
  if (pres.every((c) => c === ".")) return "all-qual"
  if (pres.some((c) => c === ".")) return "mixed"
  return "bare"
}

const KIND_OK: Record<string, Set<string> | null> = {
  instantiates: new Set(["class", "struct", "enum", "type", "typealias"]),
  calls: new Set(["function", "method", "constructor"]),
  uses: null,
  implements: null,
  extends: null,
  overrides: null,
}

export function applySwiftRound12Scope(rawDb: any, projectId: string): SwiftRound12Outcome {
  const out: SwiftRound12Outcome = {
    scannedBound: 0,
    keptBound: 0,
    withdrawnBound: 0,
    scannedUnbound: 0,
    bound: 0,
    disposedDecorates: 0,
    leftUnbound: 0,
    reasonCounts: {},
  }
  const bump = (k: string) => {
    out.reasonCounts[k] = (out.reasonCounts[k] ?? 0) + 1
  }

  const files = new Map<string, FileRow>()
  for (const r of rawDb
    .prepare(`SELECT id, relative_path AS relPath, language FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]) {
    files.set(String(r.id), {
      id: String(r.id),
      relPath: String(r.relPath),
      language: r.language ?? null,
    })
  }
  const fileByPath = new Map<string, string>()
  for (const f of files.values()) fileByPath.set(f.relPath, f.id)

  const imports = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(`SELECT file_id AS fid, imported_name AS n, import_path AS p FROM brain_import WHERE project_id = ?`)
    .all(projectId) as any[]) {
    const fid = String(r.fid)
    const s = imports.get(fid) ?? new Set<string>()
    s.add(String(r.n ?? ""))
    s.add(String(r.p ?? ""))
    imports.set(fid, s)
  }

  const symById = new Map<string, SymRow>()
  const declsByFile = new Map<string, Set<string>>()
  const topByModuleName = new Map<string, SymRow[]>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS name, s.symbol_type AS st, s.line_start AS ls, s.line_end AS le,
              s.visibility AS vis, s.source_text AS txt, s.file_id AS fid, f.relative_path AS rp
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND lower(COALESCE(f.language,'')) = 'swift'`,
    )
    .all(projectId) as any[]) {
    const row: SymRow = {
      id: String(r.id),
      name: String(r.name ?? ""),
      symbolType: String(r.st ?? ""),
      lineStart: r.ls == null ? null : Number(r.ls),
      lineEnd: r.le == null ? null : Number(r.le),
      visibility: r.vis == null ? null : String(r.vis),
      sourceText: r.txt == null ? null : String(r.txt),
      fileId: String(r.fid),
      relPath: String(r.rp),
    }
    symById.set(row.id, row)
    if (row.name) {
      const d = declsByFile.get(row.fileId) ?? new Set<string>()
      d.add(row.name)
      declsByFile.set(row.fileId, d)
      if (row.symbolType !== "extension" && !row.relPath.startsWith("docs/") && isTopLevel(row.sourceText)) {
        const key = `${moduleOf(row.relPath)}\u0000${row.name}`
        const arr = topByModuleName.get(key) ?? []
        arr.push(row)
        topByModuleName.set(key, arr)
      }
    }
  }

  const lineFor = (src: SymRow | undefined, lineNumber: number | null): string | null => {
    if (!src || !src.sourceText || src.lineStart == null || lineNumber == null) return null
    const lines = src.sourceText.split("\n")
    const idx = lineNumber - src.lineStart
    if (idx < 0 || idx >= lines.length) return null
    return lines[idx]!
  }

  const visibleFrom = (s: SymRow, srcPath: string, srcFileId: string): boolean => {
    const sm = moduleOf(srcPath)
    const tm = moduleOf(s.relPath)
    const vis = s.visibility ?? "internal"
    if (vis === "private" || vis === "fileprivate") {
      return s.fileId === srcFileId || sm === tm && s.fileId === srcFileId
    }
    if (sm === tm) return true
    if (vis !== "public" && vis !== "open") return false
    const imp = imports.get(srcFileId)
    return !!imp && imp.has(tm)
  }

  const candidatesFor = (srcPath: string, srcFileId: string, leaf: string): SymRow[] => {
    const sm = moduleOf(srcPath)
    const outMap = new Map<string, SymRow>()
    const add = (mod: string) => {
      for (const s of topByModuleName.get(`${mod}\u0000${leaf}`) ?? []) {
        if (visibleFrom(s, srcPath, srcFileId)) outMap.set(s.id, s)
      }
    }
    add(sm)
    if (sm !== "Alamofire" && sm !== "manifest") {
      const imp = imports.get(srcFileId)
      if (imp?.has("Alamofire")) add("Alamofire")
    }
    return [...outMap.values()]
  }

  // ── 1. BOUND module-scope rows: keep or withdraw ─────────────────────────────────────────
  const boundRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS rt, r.target_external AS leaf, r.line_number AS ln,
              r.source_symbol_id AS ssid, r.target_symbol_id AS tid,
              json_extract(COALESCE(r.metadata,'{}'),'$.bindingBasis') AS bb
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingBasis') = 'swift-module-scope'`,
    )
    .all(projectId) as any[]
  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_remove(
              json_set(COALESCE(metadata,'{}'),
                '$.reasonCode', ?,
                '$.r12Withdrawn', json('true'),
                '$.r12WithdrawClass', ?),
              '$.bindingBasis')
      WHERE id = ? AND project_id = ? AND target_symbol_id = ?`,
  )

  for (const r of boundRows) {
    out.scannedBound++
    const src = symById.get(String(r.ssid ?? ""))
    const tgt = symById.get(String(r.tid ?? ""))
    let why: string | null = null
    if (!src || !tgt) why = "row-or-target-symbol-missing"
    else {
      if (!isTopLevel(tgt.sourceText)) why = "nested-target"
      else if (!visibleFrom(tgt, src.relPath, src.fileId)) why = "module-visibility-invalid"
      else {
        const k = KIND_OK[String(r.rt)]
        if (k && !k.has(tgt.symbolType)) why = "kind-mismatch"
        else {
          const line = lineFor(src, r.ln == null ? null : Number(r.ln))
          const q = occShape(line, String(r.leaf ?? ""))
          if (q === "all-qual") why = "member-access-all-qualified"
          else if (q === "mixed") why = "member-access-mixed"
          else if (q === "none" && !(tgt.symbolType === "class" || tgt.symbolType === "struct")) why = "leaf-not-on-row-line"
        }
      }
    }
    if (!why) {
      out.keptBound++
    } else {
      out.withdrawnBound++
      bump(`withdraw:${why}`)
      withdraw.run(
        "r12-withdrawn-module-scope-binding-unsound",
        why,
        String(r.id),
        projectId,
        String(r.tid),
      )
    }
  }

  // ── 2. UNBOUND r1 rows: bind the provable narrow subset ──────────────────────────────────
  const unboundRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS rt, r.target_external AS leaf, r.line_number AS ln,
              r.source_symbol_id AS ssid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(COALESCE(f.language,'')) = 'swift'
          AND r.target_symbol_id IS NULL
          AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`,
    )
    .all(projectId) as any[]
  // A re-disposed decorates row is no longer an r1 withdrawal, so the r1 premise marker is
  // removed as well as the r1 bindingPolicy (stale metadata on a row whose disposition changed is
  // the same defect class as a stale label).
  const disposeDecorates = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(
              json_remove(COALESCE(metadata,'{}'), '$.premiseMismatch', '$.premiseMismatchProof'),
              '$.bindingPolicy', 'refused-attribute-is-not-a-declaration',
              '$.reasonCode', 'a-swift-attribute-is-not-a-declaration-whatever-it-is-called')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND json_extract(COALESCE(metadata,'{}'),'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`,
  )
  // A BOUND row is no longer a withdrawal either: remove the r1 bindingPolicy AND the
  // `premiseMismatch`/`premiseMismatchProof` that say "withdrawn by the r1 scoping guard" — a
  // marker asserting the row is unresolved on a resolved row would be a false statement in the
  // store (measured: the shipped restore leaves it behind on all restored rows).
  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = ?,
            metadata = json_remove(
              json_set(COALESCE(metadata,'{}'),
                '$.bindingBasis', '${R12_BASIS}',
                '$.reasonCode', ?),
              '$.bindingPolicy', '$.premiseMismatch', '$.premiseMismatchProof')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of unboundRows) {
    out.scannedUnbound++
    const rt = String(r.rt ?? "")
    const leaf = String(r.leaf ?? "")
    const src = symById.get(String(r.ssid ?? ""))
    if (!src || !leaf) {
      out.leftUnbound++
      bump("unbound:source-or-leaf-missing")
      continue
    }
    if (rt === "decorates") {
      // An attribute is not a declaration. Re-dispose it honestly by KIND (never bind it):
      // the attribute arm's own policy, so the row stops being a mislabelled `refused-r1-...`.
      const res = disposeDecorates.run(String(r.id), projectId)
      if (Number(res?.changes || 0) > 0) out.disposedDecorates++
      else out.leftUnbound++
      bump("unbound:decorates-disposed-by-kind")
      continue
    }
    const k = KIND_OK[rt]
    if (k === undefined) {
      out.leftUnbound++
      bump(`unbound:kind-not-consumed:${rt}`)
      continue
    }
    const cands = candidatesFor(src.relPath, src.fileId, leaf)
    if (cands.length === 0) {
      out.leftUnbound++
      bump("unbound:no-visible-top-level")
      continue
    }
    if (cands.length > 1) {
      out.leftUnbound++
      bump("unbound:ambiguous-visible-top-level")
      continue
    }
    const tgt = cands[0]!
    if (k && !k.has(tgt.symbolType)) {
      out.leftUnbound++
      bump("unbound:kind-mismatch")
      continue
    }
    const line = lineFor(src, r.ln == null ? null : Number(r.ln))
    const q = occShape(line, leaf)
    if (q === "none") {
      out.leftUnbound++
      bump("unbound:leaf-not-on-row-line")
      continue
    }
    if (q === "all-qual" || q === "mixed") {
      out.leftUnbound++
      bump(`unbound:member-access-${q}`)
      continue
    }
    if (declsByFile.get(src.fileId)?.has(leaf)) {
      out.leftUnbound++
      bump("unbound:shadowed-by-source-file-declaration")
      continue
    }
    const res = bind.run(
      tgt.id,
      tgt.fileId === src.fileId ? 0 : 1,
      R12_REASON,
      String(r.id),
      projectId,
    )
    if (Number(res?.changes || 0) > 0) {
      out.bound++
    } else {
      out.leftUnbound++
      bump("unbound:update-no-op")
    }
  }
  return out
}
