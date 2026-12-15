/**
 * GO — REBIND WITHDRAWN SAME-PACKAGE ROWS.
 *
 * ## The defect this repairs
 *
 * A Go package is a DIRECTORY. Two files in one directory share a package scope, so a declaration in
 * `client/client.go` is reachable from `client/testing.go` with no qualifier and no import — Go has no
 * import statement between files of the same package at all. Verified at source: both files declare
 * `package client` and neither imports the other, yet `acl.go` uses `Client` from `client.go` freely.
 *
 * The Go width guards (qualified/bare) withdraw a row when the declaration the ANALYZER chose lives
 * in another package. That withdrawal is CORRECT — a bare name in package `client` cannot mean
 * `api.NewClient`. But the withdrawal is only the safe half. When the caller's own directory declares
 * that name, the correct answer was sitting beside the wrong one and was discarded.
 *
 * MEASURED on the nomad store: `refused-r1-bare-leaf-unscoped` is the largest channel at 50,498 rows,
 * of which **7,979 have exactly one same-package declaration** — zero ambiguity, so binding them is
 * not a guess. The other 42,519 split into 6,673 with several candidates (still ambiguous, left
 * alone) and 35,846 with none (correctly refused).
 *
 * ## What this does NOT do
 *
 * It does not loosen any guard and does not touch a row that is still bound. It only restores a row
 * that a guard already unbound, and only when the caller's own package declares the name exactly
 * once. A second candidate, or a candidate in another directory, leaves the row exactly where the
 * guard put it.
 *
 * ## Why the withdrawal policy is REMOVED on restore
 *
 * Idempotence. The selection predicate is "carries a withdrawn-/refused- policy AND is unbound", so a
 * restored row that kept its withdrawal policy would be re-selected on the next run and stamped
 * again. Removing the policy keys makes the second run select nothing — which is the only way to know
 * the pass converged rather than merely ran.
 */

export const GO_SAME_PACKAGE_REBIND_POLICY = "rebind-go-same-package"

/** Policies this pass may repair. Deliberately explicit: a new guard must opt IN, not be swept up. */
export const GO_REPAIRABLE_POLICIES = [
  "refused-r1-bare-leaf-unscoped",
  "withdrawn-go-bare-name-other-package",
  "withdrawn-go-qualified-wrong-package",
  "withdrawn-go-qualified-external",
] as const

export interface GoSamePackageRebindOutcome {
  /** Unbound rows carrying a repairable policy. */
  scanned: number
  /** Rows restored to a declaration in the caller's own package. */
  rebound: number
  /** Rows whose name has no declaration in the caller's directory — correctly left refused. */
  noSamePackageCandidate: number
  /** Rows whose name has MORE THAN ONE declaration there — left alone, ambiguity not resolved. */
  ambiguous: number
}

/**
 * Restore withdrawn Go rows to the same-package declaration their caller's directory provides.
 *
 * @param rawDb   a better-sqlite3 handle
 * @param projectId project whose Go rows are examined
 * @param opts.onlySourceFileIds restrict to rows sourced from these files (incremental runs)
 */
export function applyGoSamePackageRebind(
  rawDb: any,
  projectId: string,
  opts: { onlySourceFileIds?: string[] } = {},
): GoSamePackageRebindOutcome {
  const out: GoSamePackageRebindOutcome = {
    scanned: 0,
    rebound: 0,
    noSamePackageCandidate: 0,
    ambiguous: 0,
  }

  /** file id -> project-relative directory (the Go package). "" is the module root, itself a package. */
  const dirOfFile = new Map<string, string>()
  for (const r of rawDb
    .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND COALESCE(language,'') = 'go'`)
    .all(projectId) as any[]) {
    const p = String(r.relative_path ?? "")
    const i = p.lastIndexOf("/")
    dirOfFile.set(String(r.id), i < 0 ? "" : p.slice(0, i))
  }

  /** "<dir>\0<name>" -> the symbol ids declaring that name in that directory. */
  const decls = new Map<string, Array<{ id: string; fileId: string }>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.file_id AS fid, s.name AS n
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND COALESCE(f.language,'') = 'go'`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.fid)
    const dir = dirOfFile.get(fid)
    if (dir === undefined) continue
    const name = String(r.n ?? "")
    if (name.length === 0) continue
    const key = `${dir}\u0000${name}`
    const list = decls.get(key) ?? (decls.set(key, []), decls.get(key)!)
    list.push({ id: String(r.id), fileId: fid })
  }

  const policyFilter = GO_REPAIRABLE_POLICIES.map(() => "?").join(",")
  const fileFilter =
    opts.onlySourceFileIds && opts.onlySourceFileIds.length > 0
      ? `AND sf.id IN (${opts.onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name, sf.id AS sfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language,'') = 'go'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy') IN (${policyFilter})
          ${fileFilter}`,
    )
    .all(projectId, ...GO_REPAIRABLE_POLICIES, ...(fileFilter ? opts.onlySourceFileIds! : [])) as any[]

  /**
   * The bind: set the target AND strip every withdrawal/disposition key, so this row cannot be
   * selected again. `json_remove` on the whole set is what makes the pass idempotent.
   */
  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = 0,
            metadata = json_remove(
                         json_set(COALESCE(metadata,'{}'),
                           '$.bindingPolicy', '${GO_SAME_PACKAGE_REBIND_POLICY}',
                           '$.bindingBasis', 'go-same-package-scope',
                           '$.reasonCode', 'a-go-declaration-in-the-callers-own-directory-is-reachable-with-no-import',
                           '$.reboundAt', ?),
                         '$.withdrawnAt')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  const now = Date.now()
  for (const r of rows) {
    out.scanned++
    const dir = dirOfFile.get(String(r.sfid))
    const name = String(r.name ?? "")
    if (dir === undefined || name.length === 0) {
      out.noSamePackageCandidate++
      continue
    }
    const cands = decls.get(`${dir}\u0000${name}`) ?? []
    if (cands.length === 0) {
      out.noSamePackageCandidate++
      continue
    }
    // AMBIGUITY IS NEVER RESOLVED BY PICKING A WINNER — the rule that fixed the field table applies
    // here one channel over.
    if (cands.length > 1) {
      out.ambiguous++
      continue
    }
    const c = cands[0]!
    if (Number(bind.run(c.id, now, r.id, projectId)?.changes ?? 0) > 0) out.rebound++
  }
  return out
}
