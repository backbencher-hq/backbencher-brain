/**
 * GO — A QUALIFIED REFERENCE WHOSE QUALIFIER IS AN EXTERNAL IMPORT IS A DECLARED DEPENDENCY,
 * NOT A RESOLUTION FAILURE. This module supplies the missing store-side arm.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DEFECT, AND WHY IT IS THE WHOLE GO GAP
 *
 * Go's analyzer is per-file, so a qualified reference is stored as its LEAF plus the expression
 * text: `metrics.MeasureSince` publishes `target_external = 'MeasureSince'` with
 * `metadata.callExpression = 'metrics.MeasureSince'`. The store-side resolver then tries to bind
 * that leaf by NAME, finds no project declaration called `MeasureSince`, and leaves the row
 * `target_symbol_id IS NULL` with NO `bindingPolicy` and NO `externalReason`. The census contract
 * (`script/m14/axis-b-type-coverage.ts`) reads exactly that combination as INTERNAL UNRESOLVED —
 * "nobody has looked" — so the row lands in the GAP.
 *
 * But somebody HAS looked. The calling file's own import block says where `metrics` comes from:
 *
 *     client/client_stats_endpoint.go:9   metrics "github.com/hashicorp/go-metrics"
 *     client/client_stats_endpoint.go:21  metrics.MeasureSince(...)
 *
 * `github.com/hashicorp/go-metrics` is NOT this project's module path
 * (`github.com/hashicorp/nomad`), so it is outside the project BY THE PROJECT'S OWN GO.MOD. The
 * proof is already in two places the store holds and no pass reads together: `brain_import` (the
 * file's import list, with `is_external` computed by `goImportExternality` from the real module
 * path) and the row's own recorded `callExpression`.
 *
 * Go's grammar makes the conclusion total. A selectored identifier `pkg.Leaf` has exactly one
 * meaning: a member of the package bound to `pkg`. If `pkg` is an import of an EXTERNAL package,
 * then the target is a declaration in that external package — no declaration in this project can
 * be what the line means. That is not a lower-confidence binding or a missing candidate; it is a
 * construct the project's own import list refutes as internal.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * MEASURED — whole-store Go, nomad, `.tmp-go-whole` (project a34162e6…)
 *
 * GAP (the contract's INTERNAL UNRESOLVED) for Go sources: 33,866 of the store's 47,712.
 *
 *   kind          GAP     classifiable by this pass   already a named refusal   other shape
 *   calls        18,534              12,512                       5,930              92
 *   uses          3,129                 961                       2,053             115
 *   references    2,499               1,564                         529             406
 *   instantiates  1,204                 838                         349              17
 *   imports       8,498                   0                           0           8,498
 *
 * Of the 18,534 `calls` GAP rows, 18,529 carry a recorded qualified expression and 13,507 name a
 * qualifier that IS an import of the calling file marked `is_external = 1`. The top qualifiers are
 * exactly what a third-party test library looks like once a project depends on it:
 * `must` 6,851 (github.com/shoenig/test/must), `require` 2,140 (stretchr/testify/require),
 * `protoimpl` 660, `msgpackrpc` 521, `time` 487 (stdlib).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS PASS DOES NOT DO, AND THE THREE GUARDS THAT KEEP IT HONEST
 *
 * 1. IT NEVER TOUCHES A BOUND ROW. Every statement is scoped `target_symbol_id IS NULL`. A
 *    declared-external claim can therefore never withdraw or re-point a resolution; it can only
 *    re-label a row that is already unbound. The `resolved` column of the coverage contract is
 *    unchanged by construction.
 *
 * 2. IT REQUIRES THE IMPORT TO BE THE ONLY BINDING OF THAT NAME IN THE FILE. `brain_import` can
 *    hold more than one row for a qualifier (an alias reused, or a path plus its dotted import).
 *    When the qualifying bindings disagree about EXTERNALITY the row is left alone: a qualifier
 *    that is sometimes an external import is genuinely ambiguous evidence, and this pass refuses
 *    to pick. (Only rows where EVERY binding that names the qualifier is external are claimed.)
 *
 * 3. IT REQUIRES THAT A FILE-LOCAL DECLARATION CANNOT SHADOW THE QUALIFIER. A `variable` symbol
 *    named `must` declared in the same file would make `must.NotNil` a member access on a value,
 *    not a package selector. When the calling file declares a symbol under the qualifier's own
 *    name the row is left alone rather than claimed. Measured exposure: 87 of the 16,896
 *    qualified rows this pass can otherwise classify (0.51%) — the guard costs 87 rows and
 *    removes the only way the proof could be wrong.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE CLAIM IS PUBLISHED THE WAY IT IS
 *
 * `isExternalTarget` / `externalReason` / `externalProof` are the store's existing declared-
 * external vocabulary, read by the contract's own bucket expression and by
 * `script/m14/incoming-rule.ts` EXTERNAL_KEYS. `bindingPolicy = 'declared-external'` is the
 * contract's by-design spelling, so the row is attributable to a rule rather than to a bundle.
 * The proof names the import PATH, so a reader can check the claim against go.mod without
 * re-running anything.
 *
 * `reasonCode` is deliberately left at the analyzer's own value: this pass answers the BIND
 * question, not the confidence question, and rewriting the analyzer's stated reason would make
 * two different facts share one field.
 */

/** The marker written into `metadata.bindingPolicy`. */
export const GO_QUALIFIER_EXTERNAL_POLICY = "declared-external"

/** The `metadata.externalReason` this pass publishes. */
export const GO_QUALIFIER_EXTERNAL_REASON = "qualified-selector-names-an-external-package"

export interface GoQualifierExternalOutcome {
  /** Unresolved Go referential rows examined. */
  scanned: number
  /** Rows re-labelled declared-external (they were correctly unresolved all along). */
  declared: number
  /** Rows left alone because the qualifier is not an import of the calling file. */
  notAnImport: number
  /** Rows left alone because the qualifier maps to conflicting import bindings. */
  ambiguousImport: number
  /** Rows left alone because the calling file declares a symbol under the qualifier's name. */
  shadowed: number
  /** Rows left alone because no one-dot expression was recorded. */
  noExpression: number
}

/**
 * The relationship kinds whose target is a REFERENCE to a declaration rather than a declaration
 * itself. `contains` is excluded by construction (its target IS the thing it contains), and
 * `imports`/`exports` are excluded because their target is a module PATTERN or the receiving
 * module's binding — neither is a `pkg.Leaf` selector, so the proof does not apply to them.
 */
const REFERENTIAL_KINDS = ["calls", "uses", "references", "instantiates"] as const

/** A Go identifier per the spec's ASCII letter/digit rule. */
function isGoIdentifier(s: string): boolean {
  if (s.length === 0) return false
  const c0 = s.charCodeAt(0)
  if (!((c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122) || c0 === 95)) return false
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95)) return false
  }
  return true
}

/**
 * The QUALIFIER of a `pkg.Leaf` expression, or null when the expression is not that shape.
 *
 * DEEPER CHAINS ARE INCLUDED on purpose and the reason is the grammar, not a convenience:
 * `protoimpl.X.MessageStateOf` selects a member of the TYPE `protoimpl.X`, and `protoimpl` is
 * still the package. The package claim is made by the FIRST segment in both shapes, so a chain
 * of any depth carries the same proof. A path-shaped or colon-carrying target is not a Go
 * selector and is rejected.
 */
export function goSelectorQualifier(expression: string | null | undefined): string | null {
  if (typeof expression !== "string") return null
  const expr = expression.trim()
  if (expr.length === 0) return null
  if (expr.includes("/") || expr.includes(":") || expr.includes(" ")) return null
  const firstDot = expr.indexOf(".")
  if (firstDot <= 0) return null
  const qualifier = expr.slice(0, firstDot)
  return isGoIdentifier(qualifier) ? qualifier : null
}

/**
 * Declare unresolved Go referential rows whose qualifier names an EXTERNAL import of their own
 * file to be declared external.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 * @param onlySourceFileIds restricts the pass to rows sourced from these files (incremental runs)
 */
export function applyGoQualifierExternalDeclaration(
  rawDb: any,
  projectId: string,
  onlySourceFileIds?: string[],
): GoQualifierExternalOutcome {
  const out: GoQualifierExternalOutcome = {
    scanned: 0,
    declared: 0,
    notAnImport: 0,
    ambiguousImport: 0,
    shadowed: 0,
    noExpression: 0,
  }

  // ── per-file import table ────────────────────────────────────────────────────────────────
  // `imported_as` is the explicit alias when the source wrote one; when it is NULL the local
  // binding is the path's LAST SEGMENT (`github.com/shoenig/test/must` binds `must`). The
  // analyzer's own `processGoImportSpec` publishes `imported_name` as that segment, so either
  // key gives the same answer — both are read so a row written by an older version is still
  // reachable.
  //
  // A qualifier maps to a SET of import paths, not one. When the set holds both an external and
  // an internal path the evidence is contradictory and the row is left alone (guard 2).
  const importsByFile = new Map<string, Map<string, { paths: Set<string>; allExternal: boolean }>>()
  const importRows = rawDb
    .prepare(
      `SELECT i.file_id AS fid, i.imported_as AS alias, i.imported_name AS iname,
              i.import_path AS path, i.is_external AS ext
         FROM brain_import i
         JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'go'`,
    )
    .all(projectId) as any[]
  for (const r of importRows) {
    const path = String(r.path ?? "")
    if (path.length === 0) continue
    const qualifier = r.alias ? String(r.alias) : String(r.iname ?? "") || path.slice(path.lastIndexOf("/") + 1)
    if (qualifier.length === 0) continue
    const fid = String(r.fid)
    let byQual = importsByFile.get(fid)
    if (!byQual) { byQual = new Map(); importsByFile.set(fid, byQual) }
    const entry = byQual.get(qualifier) ?? { paths: new Set<string>(), allExternal: true }
    entry.paths.add(path)
    if (Number(r.ext ?? 0) !== 1) entry.allExternal = false
    byQual.set(qualifier, entry)
  }

  // ── file-local declarations, for guard 3 ─────────────────────────────────────────────────
  // A symbol declared in the calling file under the qualifier's own name shadows the import: the
  // selector is then a member access on a value, and the package proof does not apply.
  const declaredNamesByFile = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.file_id AS fid, s.name AS name
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'go'`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.fid)
    let set = declaredNamesByFile.get(fid)
    if (!set) { set = new Set(); declaredNamesByFile.set(fid, set) }
    set.add(String(r.name ?? ""))
  }

  // ── the candidate rows ──────────────────────────────────────────────────────────────────
  // Scoped to UNBOUND rows with no existing policy and no existing external claim, so the pass
  // is idempotent and cannot overwrite another arm's decision.
  const fileFilter =
    onlySourceFileIds && onlySourceFileIds.length > 0
      ? `AND sf.id IN (${onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, sf.id AS sfid,
              json_extract(r.metadata, '$.callExpression') AS ce,
              json_extract(r.metadata, '$.selectorText')   AS se,
              json_extract(r.metadata, '$.qualifiedType')  AS qt
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'go'
          AND r.relationship_type IN (${REFERENTIAL_KINDS.map(() => "?").join(",")})
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL
          AND json_extract(r.metadata, '$.isExternalTarget') IS NOT 1
          AND json_extract(r.metadata, '$.externalReason') IS NULL
          ${fileFilter}`,
    )
    .all(projectId, ...REFERENTIAL_KINDS, ...(fileFilter ? onlySourceFileIds! : [])) as any[]

  const declare = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', '${GO_QUALIFIER_EXTERNAL_REASON}',
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', '${GO_QUALIFIER_EXTERNAL_POLICY}',
              '$.externalProvenance', 'go-qualifier-external-declaration')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    // The row's OWN recorded expression, in the order the analyzer publishes them. Any one being
    // a `pkg.Leaf` selector is enough: they all describe the same source site.
    let qualifier: string | null = null
    for (const cand of [r.ce, r.se, r.qt]) {
      qualifier = goSelectorQualifier(typeof cand === "string" ? cand : null)
      if (qualifier !== null) break
    }
    if (qualifier === null) { out.noExpression++; continue }

    const byQual = importsByFile.get(String(r.sfid))
    const entry = byQual?.get(qualifier)
    if (!entry) { out.notAnImport++; continue }
    if (!entry.allExternal) { out.ambiguousImport++; continue }
    if (declaredNamesByFile.get(String(r.sfid))?.has(qualifier)) { out.shadowed++; continue }

    // Deterministic choice among the paths that bound this qualifier: sorted, first. More than
    // one path can only occur with a duplicate import block, and any of them is external (guard
    // 2 already proved every binding is), so the choice cannot change the verdict — only which
    // path the proof cites.
    const path = [...entry.paths].sort()[0]!
    const ok = declare.run(
      path,
      `the calling file imports '${qualifier}' from '${path}', which is outside this project's own module space (goImportExternality says outside; no project file bears it); a selectored '${qualifier}.Leaf' therefore names a member of that external package, and no declaration in this project can be its target`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }
  return out
}
