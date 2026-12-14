/**
 * KOTLIN — REBIND THE BARE-SPELLING ROWS THAT THE SOURCE FILE'S OWN IMPORTS AND PACKAGE SETTLE.
 *
 * ## The population this addresses
 *
 * 16,966 Kotlin rows carry `refused-non-code-target-language`. That guard was correct to fire: the
 * binder had matched a bare spelling against the project-wide qualified-name table and landed on an
 * HTML API-doc page, because `where`, `insert`, `append` and `integer` are SQL-builder methods in
 * `exposed-core` AND headings in the generated docs. The lead's rebind recovered 592 of the rows
 * whose target was a doc language. What remains is the set where SEVERAL Kotlin declarations share
 * the name, so name-uniqueness cannot settle the row.
 *
 * ## What this module claims, and what it refuses to claim
 *
 * It rebinds ONLY where the source file's own text supplies a discriminator. Two of them, both
 * properties of the FILE rather than of the name:
 *
 *   D1 NAMED IMPORT. The file writes `import <path>` (optionally aliased) binding a local name. If
 *      exactly ONE project symbol has `qualified_name == <path>`, the import names it and nothing
 *      else can be meant. This is not a guess: a Kotlin import statement is a binding declaration.
 *
 *   D3 PACKAGE REACHABILITY. With no named import for the name, a bare identifier resolves through
 *      the file's OWN package and the packages it star-imports. If exactly ONE candidate is visible
 *      through those, it is the only declaration the language could resolve to.
 *
 * It does NOT attempt `D2 OVERLOAD` rows. Those are rows where several overloads share ONE
 * `qualified_name`, so the import names a declaration SET, not a declaration. Kotlin separates
 * overloads by ARITY, and this store records no arity on a relationship row, so nothing in the row
 * distinguishes `insert { }` from `insert(selectQuery, columns)`. Guessing would be the exact defect
 * the lead hit in Elixir (`if (hits.length === 1) chosen = hits[0]` — accepting a single candidate
 * without checking the constraint the row states). 1,663 rows stay refused and are REPORTED.
 *
 * ## The safety conditions, applied per row rather than to the population
 *
 * Every claim is additionally required to satisfy:
 *   S1 the candidate is not the row's own source symbol;
 *   S2 the candidate is a TOP-LEVEL declaration (`owner_symbol_id IS NULL`) for the D3 class — a
 *      member cannot be reached by a bare name from another file's package scope, it needs a
 *      receiver. Measured on the population: 1,467 of 1,469 D3 candidates are top-level, and the
 *      two members are refused rather than bound;
 *   S3 for a `calls` row, the candidate kind must be invocable (function / method / property);
 *   S4 the import's LOCAL name (alias-aware) must equal the row's target leaf.
 *
 * ## What it never touches
 *
 * `target_symbol_id IS NOT NULL` is excluded at selection, so a row this module cannot see can never
 * be re-pointed: it only ever moves a REFUSED row to BOUND, never the reverse, and it never
 * overwrites another guard's decision. It is idempotent because a rebound row stops matching the
 * `refused-non-code-target-language` predicate.
 *
 * ## Measured on the Exposed store before it was written
 *
 *   population                              16,966
 *   D1 named import settles                    613
 *   D3 package settles                       1,469   (1,467 top-level, 2 members refused)
 *   D2 overload, no arity in the row         1,663   REPORTED, not bound
 *   everything else (no discriminator)      ~13,221   REPORTED, not bound
 */

/** The policy a rebound row receives, distinct from the refusal it is lifted out of. */
export const KOTLIN_IMPORT_SCOPE_REBIND_POLICY = "rebound-kotlin-import-or-package-scope"

/** The refusal this pass is allowed to lift. Nothing else. */
const REFUSAL = "refused-non-code-target-language"

export interface KotlinImportScopeRebindResult {
  /** Rows examined (all kotlin rows carrying the refusal). */
  scanned: number
  /** Rows bound by a named import (D1). */
  boundByImport: number
  /** Rows bound by own-package / star-import reachability (D3). */
  boundByPackage: number
  /** Rows left refused because several overloads share the imported qualified name (D2). */
  overloadsUnprovable: number
  /** Rows left refused because no discriminator exists. */
  noDiscriminator: number
  /** D3 candidates that were members, not top-level declarations — refused rather than bound. */
  refusedMemberCandidate: number
}

/** Kinds a named import can bind (a Kotlin import names a top-level declaration). */
const IMPORTABLE_KINDS = new Set(["function", "class", "object", "interface", "enum", "type", "property", "method"])
/** Kinds a `calls` row may legitimately name. */
const INVOCABLE_KINDS = new Set(["function", "method", "property"])

/**
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 */
export function applyKotlinImportScopeRebind(
  rawDb: any,
  projectId: string,
): KotlinImportScopeRebindResult {
  const out: KotlinImportScopeRebindResult = {
    scanned: 0,
    boundByImport: 0,
    boundByPackage: 0,
    overloadsUnprovable: 0,
    noDiscriminator: 0,
    refusedMemberCandidate: 0,
  }

  // ── the candidate index, keyed BOTH by qualified name and by simple name ──────────────────
  const byQualified = new Map<string, Array<{ id: string; kind: string; name: string; fileId: string; owner: string | null }>>()
  const byName = new Map<string, Array<{ id: string; kind: string; name: string; fileId: string; owner: string | null; pkg: string }>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS name, s.file_id AS fid, s.qualified_name AS qn,
              s.symbol_type AS kind, s.owner_symbol_id AS owner
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'kotlin'
          AND s.qualified_name IS NOT NULL`,
    )
    .all(projectId) as any[]) {
    const qn = String(r.qn ?? "")
    if (qn.length === 0) continue
    const pkg = qn.includes(".") ? qn.slice(0, qn.lastIndexOf(".")) : ""
    const entry = {
      id: String(r.id), kind: String(r.kind ?? ""), name: String(r.name ?? ""),
      fileId: String(r.fid), owner: r.owner == null ? null : String(r.owner), pkg,
    }
    let a = byQualified.get(qn); if (!a) { a = []; byQualified.set(qn, a) }
    a.push(entry)
    const n = entry.name
    let b = byName.get(n); if (!b) { b = []; byName.set(n, b) }
    b.push(entry)
  }

  // ── per-file import map (alias-aware) and star-imported package set ───────────────────────
  const namedByFile = new Map<string, Map<string, string>>()
  for (const r of rawDb
    .prepare(
      `SELECT i.file_id AS fid, i.imported_name AS iname, i.imported_as AS alias, i.import_path AS path
         FROM brain_import i
         JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'kotlin'`,
    )
    .all(projectId) as any[]) {
    const path = String(r.path ?? "")
    if (path.length === 0) continue
    const local = String(r.alias || r.iname || "")
    if (local.length === 0 || local === "*") continue
    const fid = String(r.fid)
    let m = namedByFile.get(fid); if (!m) { m = new Map(); namedByFile.set(fid, m) }
    m.set(local, path)
  }
  const packagesByFile = new Map<string, Set<string>>()
  const addPkg = (fid: string, pkg: string): void => {
    if (!pkg) return
    let s = packagesByFile.get(fid); if (!s) { s = new Set(); packagesByFile.set(fid, s) }
    s.add(pkg)
  }
  for (const [qn, entries] of byQualified) {
    const pkg = qn.includes(".") ? qn.slice(0, qn.lastIndexOf(".")) : ""
    for (const e of entries) addPkg(e.fileId, pkg)
  }
  for (const r of rawDb
    .prepare(
      `SELECT sf.id AS fid, r.target_external AS te
         FROM brain_relationship r
         JOIN brain_file sf ON sf.id = (SELECT s.file_id FROM brain_symbol s WHERE s.id = r.source_symbol_id)
        WHERE r.project_id = ? AND COALESCE(sf.language, '') = 'kotlin'
          AND r.relationship_type = 'imports'
          AND json_extract(r.metadata, '$.isWildcard') = 1`,
    )
    .all(projectId) as any[]) {
    const te = String(r.te ?? "")
    if (te.length === 0) continue
    addPkg(String(r.fid), te.endsWith(".*") ? te.slice(0, -2) : te)
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS te, r.relationship_type AS rt,
              ss.id AS ssid, ss.file_id AS sfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'kotlin'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') = ?`,
    )
    .all(projectId, REFUSAL) as any[]

  if (rows.length === 0) return out

  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reboundReason', ?,
              '$.reboundFrom', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const target = String(r.te ?? "").trim()
    if (target.length === 0) { out.noDiscriminator++; continue }
    const leaf = target.includes(".") ? target.slice(target.lastIndexOf(".") + 1) : target
    const sfid = String(r.sfid)
    const ssid = String(r.ssid)

    // ── D1: a named import binds this local name to a path ────────────────────────────────
    const importPath = namedByFile.get(sfid)?.get(leaf)
    if (importPath) {
      const cands = (byQualified.get(importPath) ?? []).filter((c) => c.id !== ssid)
      if (cands.length === 1) {
        const c = cands[0]
        if (!IMPORTABLE_KINDS.has(c.kind)) { out.noDiscriminator++; continue }
        if (String(r.rt) === "calls" && !INVOCABLE_KINDS.has(c.kind)) { out.noDiscriminator++; continue }
        const ch = bind.run(c.id, KOTLIN_IMPORT_SCOPE_REBIND_POLICY,
          `the file imports ${importPath} as ${leaf}, which names this declaration exactly`,
          "named-import", r.id, projectId)
        if (Number(ch?.changes ?? 0) > 0) out.boundByImport++
        continue
      }
      if (cands.length > 1) {
        // D2: several overloads share ONE qualified name. Kotlin separates them by ARITY and this
        // row carries none, so there is nothing to decide on. Reported, never bound.
        out.overloadsUnprovable++
        continue
      }
      out.noDiscriminator++
      continue
    }

    // ── D3: own package + star-imported packages are visible without a named import ──────
    const visible = (byName.get(leaf) ?? []).filter(
      (c) => c.id !== ssid && packagesByFile.get(sfid)?.has(c.pkg),
    )
    if (visible.length === 1) {
      const c = visible[0]
      // S2: a member is not reachable by a bare name from another file's package scope.
      if (c.owner !== null) { out.refusedMemberCandidate++; continue }
      if (!IMPORTABLE_KINDS.has(c.kind)) { out.noDiscriminator++; continue }
      if (String(r.rt) === "calls" && !INVOCABLE_KINDS.has(c.kind)) { out.noDiscriminator++; continue }
      const ch = bind.run(c.id, KOTLIN_IMPORT_SCOPE_REBIND_POLICY,
        `no named import; ${c.pkg || "(default package)"} is visible to this file and declares exactly one ${leaf}`,
        "package-scope", r.id, projectId)
      if (Number(ch?.changes ?? 0) > 0) out.boundByPackage++
      continue
    }

    out.noDiscriminator++
  }

  return out
}
