// Author: Muhammad Ishaq Khan
//
// ─────────────────────────────────────────────────────────────────────────────
// QUALIFIED-EXTERNAL WITHDRAWAL — the Shape A repair, as a module for the lead to wire.
//
// THE DEFECT. A row whose source line writes `pkg.Leaf` where `pkg` is an import of that file
// and that import is OUTSIDE the project, but which is nonetheless bound to a project symbol.
// The qualifier decides in Go: `pkg.Leaf` names a member of the imported package, so no
// declaration in this project can be what the line means. The binding is wrong by construction,
// not merely unproven.
//
// MEASURED (219-file consul subset, store built 2026-12-07 23:50 at e5a53123e):
//   65 rows — instantiates 4, references 61. Verified at source:
//     api/api.go:557  tlsClientConfig := &tls.Config{   -> api.Config  (api/api.go:350), conf 0.8
//     api/api.go:804  client := &http.Client{           -> api.Client  (api/api.go:633)
//     api/api.go:650  ret := make(http.Header)          -> api.Header  (api/agent.go:510)
//     api/api.go:209  ctx context.Context               -> api.Context (api/api.go:226), conf 0.95
//     api/api.go:961  err.(net.Error)                   -> api.Error   (api/api.go:107)
//
// WHY THE OBVIOUS STORE QUERY CANNOT FIND THESE, and this is the trap that hid them:
//     WHERE json_extract(metadata,'$.isStdlib')=1 AND target_symbol_id IS NOT NULL
// returns 0 on EVERY store, and that 0 is EMPTY BY CONSTRUCTION rather than an absence of
// defect. `isStdlib`/`stdlibPath` are published only on rows the analyzer left UNRESOLVED; a row
// that bound to a project symbol never carries them. The evidence is in the SOURCE LINE plus the
// file's import list, so the fix must read both — which is exactly what `refuteGoBinding` does.
//
// WHY THIS FILE IS THIN, AND WHY THAT IS THE POINT. `refuteGoBinding` in
// `go-package-locality.ts` ALREADY implements this rule and returns the exact reason
// `qualified-by-external-import`. It was never called: no file in `src/` or `script/` imports
// `go-package-locality.ts` at all, and the store-side pass in `applyGoPackageLocality` skips
// every expression containing a dot ("Only a BARE expression is a package-locality question")
// on the stated belief that a qualified reference "belongs to a different rule" — a rule that
// does not exist. So the correct, tested predicate is dead code and Shape A survives.
//
// This module therefore does NOT re-derive the rule. It supplies the missing half: the row
// query, the per-file import map, and the verdict application. Everything correctness-critical
// stays in the one function that already proves it, so the two call sites cannot drift.
// ─────────────────────────────────────────────────────────────────────────────

import { refuteGoBinding, type GoFileImport } from "./go-package-locality"

export interface QualifiedPackageWithdrawal {
  /** Rows the query touched. */
  scanned: number
  /** Rows withdrawn because the qualifier named a different in-module package. */
  withdrawn: number
  /** Rows where the import path could not be mapped to a directory (no proof either way). */
  noProof: number
  /** Rows skipped because no one-dot expression was recorded. */
  noExpression: number
}

export interface QualifiedExternalWithdrawal {
  /** Rows the query touched. */
  scanned: number
  /** Rows withdrawn because the qualifier names an external package. */
  withdrawn: number
  /** Rows the qualifier showed to be another IN-MODULE package (different defect, left alone). */
  otherPackage: number
  /** Rows where this pass had no proof and deliberately changed nothing. */
  noProof: number
  /** Rows skipped because the source expression could not be recovered. */
  noExpression: number
}

/**
 * Withdraw bindings whose own source contradicts them: `pkg.Leaf` with `pkg` an EXTERNAL
 * import, bound to a project declaration.
 *
 * WHY WITHDRAW RATHER THAN LEAVE. The owner's rule is explicit — a wrong binding is worse than
 * an unresolved one. `bb_graph`, `bb_impact` and `bb_visualize` all read a bound target as an
 * identity, so a wrong target propagates through every reverse surface. The row itself is a true
 * fact about the source (the reference exists); only the RESOLUTION is a lie.
 *
 * THE REPAIR IS SURGICAL. `target_symbol_id` is set to NULL and the proof is recorded, so the row
 * stays visible and auditable with a machine-readable reason instead of vanishing.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 * @param packageDirOf maps an import path to the project-relative directory it names, or null
 *        when this run cannot decide. Returning null is treated as NO PROOF, never as a
 *        refutation — an undecidable import must not withdraw a possibly-correct binding.
 */
export function withdrawQualifiedExternalBindings(
  rawDb: any,
  projectId: string,
  packageDirOf: (importPath: string) => string | null,
): QualifiedExternalWithdrawal {
  const out: QualifiedExternalWithdrawal = {
    scanned: 0,
    withdrawn: 0,
    otherPackage: 0,
    noProof: 0,
    noExpression: 0,
  }

  // Per-file import bindings, keyed by file id. `imported_as` is the explicit alias when the
  // source wrote one, else NULL and the qualifier is the path's last segment.
  const importsByFile = new Map<string, GoFileImport[]>()
  for (const r of rawDb
    .prepare(
      `SELECT i.file_id AS fid, i.imported_as AS alias, i.import_path AS path,
              i.is_external AS ext
         FROM brain_import i
         JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'go'`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.fid)
    const path = String(r.path ?? "")
    if (path.length === 0) continue
    const qualifier = r.alias ? String(r.alias) : path.slice(path.lastIndexOf("/") + 1)
    if (qualifier.length === 0) continue
    const list = importsByFile.get(fid) ?? (importsByFile.set(fid, []), importsByFile.get(fid)!)
    list.push({ path, qualifier, isExternal: Number(r.ext ?? 0) === 1 })
  }

  // The expression each row actually recorded. `qualifiedType` is the type spelling, and
  // `callExpression`/`selectorText` cover the call and selector surfaces. Any of them being a
  // one-dot `pkg.Leaf` is enough for the proof to apply; when none is, the row is NOT touched
  // (the source line could still be read, but guessing from the leaf alone is not a proof).
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              sf.id AS sfid, sf.relative_path AS sp,
              tf.relative_path AS tp,
              json_extract(r.metadata, '$.qualifiedType') AS qt,
              json_extract(r.metadata, '$.callExpression') AS ce,
              json_extract(r.metadata, '$.selectorText') AS se
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.relationship_type IN ('calls','references','uses','instantiates')
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'go'`,
    )
    .all(projectId) as any[]

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'withdrawn-go-qualified-external',
              '$.bindingBasis', 'package-locality',
              '$.reasonCode', 'go-qualified-selector-names-an-external-package',
              '$.withdrawnAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  const dir = (p: string): string => {
    const i = p.lastIndexOf("/")
    return i < 0 ? "" : p.slice(0, i)
  }

  const now = Date.now()
  for (const r of rows) {
    out.scanned++
    let expr = ""
    for (const cand of [r.qt, r.ce, r.se]) {
      if (typeof cand === "string" && cand.trim().length > 0) {
        expr = cand.trim()
        break
      }
    }
    if (expr.length === 0) {
      out.noExpression++
      continue
    }
    const imports = importsByFile.get(String(r.sfid)) ?? []
    const reason = refuteGoBinding({
      expression: expr,
      sourcePackageDir: dir(String(r.sp ?? "")),
      boundPackageDir: dir(String(r.tp ?? "")),
      imports,
      packageDirOf,
    })
    if (reason === null) {
      out.noProof++
      continue
    }
    if (reason === "qualified-by-external-import") {
      withdraw.run(now, r.id, projectId)
      out.withdrawn++
      continue
    }
    // `qualified-for-another-package` is a real refutation too, but it is a DIFFERENT defect
    // (an in-module qualifier pointing at the wrong package) and it is counted, not withdrawn
    // here, so the two can be wired and measured independently.
    if (reason === "qualified-for-another-package") {
      out.otherPackage++
      continue
    }
    out.noProof++
  }
  return out
}

/**
 * Withdraw bindings whose qualifier names a DIFFERENT in-module package than the one the target
 * sits in — the second half of the same dead-code rule (`qualified-for-another-package`).
 *
 * THE DEFECT, verified at source on the 219-file store: `api/watch/funcs_test.go:474` writes
 * `raw.([]*api.Node)` and the row bound to `Node` in `acl/policy.go:145`, while the real
 * `api.Node` struct is `api/catalog.go:16`. The qualifier `api` is an import of the calling file
 * and it names this project's `api` package, so the target must live there; `acl` is a different
 * package and Go has no rule that could produce the binding. 57 such rows measured.
 *
 * WHY IT IS A SEPARATE FUNCTION from the external case. The two are different proofs with
 * different failure modes: the external arm needs only the import's `isExternal` flag, while this
 * one needs the import PATH mapped to a project DIRECTORY — and when that mapping is impossible
 * (a module path this run cannot resolve, a project indexed below the module root) the answer is
 * NO PROOF. Keeping them apart means the lead can wire one without the other, and the counts stay
 * attributable to a rule rather than to a bundle.
 */
export function withdrawQualifiedWrongPackageBindings(
  rawDb: any,
  projectId: string,
  packageDirOf: (importPath: string) => string | null,
): QualifiedPackageWithdrawal {
  const out: QualifiedPackageWithdrawal = {
    scanned: 0,
    withdrawn: 0,
    noProof: 0,
    noExpression: 0,
  }

  const importsByFile = new Map<string, GoFileImport[]>()
  for (const r of rawDb
    .prepare(
      `SELECT i.file_id AS fid, i.imported_as AS alias, i.import_path AS path,
              i.is_external AS ext
         FROM brain_import i
         JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'go'`,
    )
    .all(projectId) as any[]) {
    const path = String(r.path ?? "")
    if (path.length === 0) continue
    const qualifier = r.alias ? String(r.alias) : path.slice(path.lastIndexOf("/") + 1)
    if (qualifier.length === 0) continue
    const fid = String(r.fid)
    const list = importsByFile.get(fid) ?? (importsByFile.set(fid, []), importsByFile.get(fid)!)
    list.push({ path, qualifier, isExternal: Number(r.ext ?? 0) === 1 })
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, sf.id AS sfid, sf.relative_path AS sp, tf.relative_path AS tp,
              json_extract(r.metadata, '$.qualifiedType') AS qt,
              json_extract(r.metadata, '$.callExpression') AS ce,
              json_extract(r.metadata, '$.selectorText') AS se
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.relationship_type IN ('calls','references','uses','instantiates')
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'go'`,
    )
    .all(projectId) as any[]

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'withdrawn-go-qualified-wrong-package',
              '$.bindingBasis', 'package-locality',
              '$.reasonCode', 'go-qualified-selector-names-another-project-package',
              '$.withdrawnAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  const dir = (p: string): string => {
    const i = p.lastIndexOf("/")
    return i < 0 ? "" : p.slice(0, i)
  }

  const now = Date.now()
  for (const r of rows) {
    out.scanned++
    let expr = ""
    for (const cand of [r.qt, r.ce, r.se]) {
      if (typeof cand === "string" && cand.trim().length > 0) {
        expr = cand.trim()
        break
      }
    }
    if (expr.length === 0) {
      out.noExpression++
      continue
    }
    const imports = importsByFile.get(String(r.sfid)) ?? []
    const reason = refuteGoBinding({
      expression: expr,
      sourcePackageDir: dir(String(r.sp ?? "")),
      boundPackageDir: dir(String(r.tp ?? "")),
      imports,
      packageDirOf,
    })
    if (reason === "qualified-for-another-package") {
      withdraw.run(now, r.id, projectId)
      out.withdrawn++
      continue
    }
    if (reason === null || reason === "qualified-by-external-import") {
      // `null` is no proof. The external case belongs to the sibling function, so leaving it
      // here keeps the two withdrawals from double-counting the same row.
      out.noProof++
      continue
    }
    out.noProof++
  }
  return out
}
