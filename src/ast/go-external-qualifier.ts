/**
 * GO — DISPOSE OF THE EXTERNAL-QUALIFIER ROWS THE QUALIFIER PASS COULD NOT SEE.
 *
 * ## The defect
 *
 * The package-qualified binder resolves `qualifier.Leaf` by matching the qualifier against the
 * calling file's imports. It deliberately filters to INTERNAL imports (`is_external = 0`), because
 * its job is to bind to a declaration this project holds. When the qualifier matches no internal
 * import it refuses the row as `refused-unvalidated-qualifier`.
 *
 * That is correct for a qualifier that is a VARIABLE. It is WRONG for a qualifier that is an EXTERNAL
 * PACKAGE: the filter guarantees no match, so every `must.Eq`, `require.Equal`, `memdb.NewWatchSet`
 * falls into a refusal that reads as "we could not check the qualifier" when the truth is "the
 * qualifier is a package this project does not contain".
 *
 * MEASURED on the nomad store: of 49,574 `refused-unvalidated-qualifier` rows, **43,612 correctly
 * match ZERO internal imports and have no external binding either** (a variable or an unknown
 * qualifier — the refusal is honest), and **5,962 have a qualifier that IS an external import**:
 *     must.Eq / must.Len / must.Error  -> github.com/shoenig/test/must
 *     require.Equal / require.New      -> github.com/stretchr/testify/require
 *     memdb.NewWatchSet                -> github.com/hashicorp/go-memdb
 * Verified at source: `client/client_test.go:48` imports testify's `require`.
 *
 * ## The disposition, and why it is the SAME proof shape as the stdlib arm
 *
 * The row is declared external on evidence the file itself wrote — its own import statement names a
 * package outside this project. That is exactly what `go-stdlib-promoted-method` does one hop out,
 * and what `applyGoImportExternalDeclaration` does at the import level: the proof is an import edge,
 * the claim names the external package, and no project declaration is fabricated.
 *
 * ## What this does NOT do
 *
 * It does not touch a row whose qualifier matches an INTERNAL import (that is the binder's job), and
 * it does not touch the 43,612 rows with no external binding — their refusal is honest and they stay
 * in the gap. It only re-labels a row whose own import list proves the target is outside the project.
 */

export const GO_EXTERNAL_QUALIFIER_POLICY = "declared-external"
export const GO_EXTERNAL_QUALIFIER_REASON = "go-qualifier-names-an-external-package"

export interface GoExternalQualifierOutcome {
  /** Rows carrying the unvalidated-qualifier policy that were examined. */
  scanned: number
  /** Rows whose qualifier is an external import — declared external. */
  disposed: number
  /** Rows whose qualifier matches no import at all — the refusal is honest, left alone. */
  noExternalQualifier: number
  /** Rows where the qualifier matched an INTERNAL import — not this pass's population. */
  internalQualifier: number
}

/**
 * Re-label `refused-unvalidated-qualifier` rows whose qualifier is an external import.
 *
 * @param rawDb     a better-sqlite3 handle
 * @param projectId project whose Go rows are examined
 * @param opts.onlySourceFileIds restrict to rows sourced from these files (incremental runs)
 */
export function applyGoExternalQualifierDisposition(
  rawDb: any,
  projectId: string,
  opts: { onlySourceFileIds?: string[] } = {},
): GoExternalQualifierOutcome {
  const out: GoExternalQualifierOutcome = {
    scanned: 0,
    disposed: 0,
    noExternalQualifier: 0,
    internalQualifier: 0,
  }

  /** file id -> qualifier -> { external paths, internal paths } */
  const importsByFile = new Map<string, Map<string, { external: string[]; internal: string[] }>>()
  for (const r of rawDb
    .prepare(
      `SELECT i.file_id AS fid,
              COALESCE(NULLIF(i.imported_as,''), NULLIF(i.imported_name,'')) AS q,
              i.import_path AS p, i.is_external AS ext
         FROM brain_import i JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language,'')='go'`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.fid)
    const q = String(r.q ?? "")
    const p = String(r.p ?? "")
    if (!q || !p) continue
    let m = importsByFile.get(fid)
    if (!m) { m = new Map(); importsByFile.set(fid, m) }
    let e = m.get(q)
    if (!e) { e = { external: [], internal: [] }; m.set(q, e) }
    if (Number(r.ext ?? 0) === 1) e.external.push(p)
    else e.internal.push(p)
  }

  const fileFilter =
    opts.onlySourceFileIds && opts.onlySourceFileIds.length > 0
      ? `AND sf.id IN (${opts.onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, sf.id AS sfid,
              json_extract(r.metadata,'$.callExpression') AS ce,
              json_extract(r.metadata,'$.qualifiedType') AS qt,
              json_extract(r.metadata,'$.typeExpression') AS te
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language,'') = 'go'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-unvalidated-qualifier'
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? opts.onlySourceFileIds! : [])) as any[]

  const dispose = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', '${GO_EXTERNAL_QUALIFIER_REASON}',
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', '${GO_EXTERNAL_QUALIFIER_POLICY}',
              '$.externalProvenance', 'go-external-qualifier')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    // The qualifier is the FIRST segment of whichever expression the row carries. Precedence mirrors
    // the binder's own: a call expression is the shape it refused on.
    let expr = ""
    for (const cand of [r.ce, r.qt, r.te]) {
      if (typeof cand === "string" && cand.trim().length > 0) { expr = cand.trim(); break }
    }
    if (expr.length === 0) { out.noExternalQualifier++; continue }
    // STRIP A LEADING POINTER/SLICE MARKER before taking the qualifier: the type fields (`qt`, `te`)
    // carry spellings like `*pkg.Type`, where the first segment is otherwise `*pkg`.
    let cleaned = expr
    while (cleaned.startsWith("*")) cleaned = cleaned.slice(1).trim()
    if (cleaned.startsWith("[]")) cleaned = cleaned.slice(2).trim()
    const dot = cleaned.indexOf(".")
    if (dot <= 0) { out.noExternalQualifier++; continue }
    const qualifier = cleaned.slice(0, dot).trim()
    if (qualifier.length === 0 || qualifier.includes("/") || qualifier.includes(".")) {
      out.noExternalQualifier++
      continue
    }
    const entry = importsByFile.get(String(r.sfid))?.get(qualifier)
    if (!entry) { out.noExternalQualifier++; continue }
    if (entry.internal.length > 0) { out.internalQualifier++; continue }
    if (entry.external.length === 0) { out.noExternalQualifier++; continue }
    // Exactly one external path is the sound case. Several would make `externalSpecifier` a guess,
    // and an ambiguous proof is worse than an honest refusal — so it stays refused.
    if (entry.external.length !== 1) { out.noExternalQualifier++; continue }
    const path = entry.external[0]!
    const ok = dispose.run(
      path,
      `the qualifier '${qualifier}' is an external import of this file (${path}), so '${expr}' names a member of a package outside this project; the qualified binder filters to internal imports and therefore could never match it`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.disposed++
  }
  return out
}
