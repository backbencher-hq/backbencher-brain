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
 * ## THE FIRST VERSION OF THIS PASS WAS ITSELF DEFECTIVE — see validation/go-lane/GO-SAME-PACKAGE-REBIND-DEFECT.md
 *
 * The original candidate map was keyed `(directory, name)` over EVERY symbol in the directory: no
 * symbol-kind filter, no owner filter, no package-clause filter, no line-nesting filter and no
 * qualifier check. MEASURED on the nomad store: it rebound **15,210** rows, of which **8,495 are
 * provably wrong** (`bindingBasis='go-same-package-scope'`):
 *
 *   - 8,276 carry a dotted expression (`qualifiedType` / `selectorText` / `selectorExpression` /
 *     `callExpression` / `typeExpression`). A qualified name (`state.State`) must name a member of
 *     the imported package; a same-directory declaration cannot satisfy it.
 *   - 219 are bare rows whose target is a `property` or `method`. Go package scope holds only
 *     `function`/`struct`/`constant`/`variable`/`type`/`interface`; a field or method is reached
 *     through a value, never by bare name.
 *   - 21 production -> `_test.go` rows (all also inside the dotted/member sets; a production file
 *     cannot name a test-only declaration).
 *   - incl. 203 rows whose target is nested inside a function or method body (the 150 nested
 *     `struct`/`type` candidates among them are not package scope either).
 *
 * It also hard-coded `is_cross_file = 0`, so **2,098** cross-file rows of the second batch (of the
 * `reboundAt=1797341928137` batch, 12,372+2,838 rows total across both batches) claimed same-file.
 *
 * ## WHAT THE FIXED PASS REQUIRES (each rule is a Go language fact)
 *
 *  1. CANDIDATE KINDS are package-scope only: `function`, `struct`, `constant`, `variable`, `type`,
 *     `interface` — never `property`, `method` or the per-file `module` pseudo-symbol.
 *  2. CANDIDATES carry no `owner_symbol_id` and are NOT nested inside a `function` or `method` body
 *     (both kinds: 150 nested package-scope-kind symbols are excluded).
 *  3. Candidates are keyed `(directory, package clause, name)`, and the SOURCE must be in the same
 *     package clause. A `_test.go` in `package foo_test` is a SEPARATE package from `package foo`
 *     even in the same directory, so `bar.Baz` in `foo_test` naming `foo`'s declaration is only
 *     admissible through the two narrow import exceptions below.
 *  4. A bare name is rebound only inside the caller's own package clause. Two exceptions, both
 *     proven by the source file's own import statement:
 *       - `import . "…/pkg"` (dot import): source clause `<pkg>_test` in the package directory may
 *         name a package-scope declaration of clause `<pkg>` (1 bound row: `client/state/StateDB`).
 *       - `foo_test` importing `…/pkg` by name `foo` (a self-import, legal in Go external tests):
 *         a DOTTED qualified type `foo.Bar` may name a package-scope declaration of clause `foo`
 *         in that directory (22 bound rows in `client/servers/manager_test.go`; 1 unbound row
 *         `api/error_unexpected_response_test.go` `api.Namespace`).
 *  5. No row with a dotted expression is rebound outside exception 4's self-import case. This
 *     excludes selector rows (`x.Field`, `pkg.Member`) and qualified types alike.
 *  6. A production source (`is_test_file = 0`) is never bound to a test-file declaration. A test
 *     source may name a production or an internal-test declaration; `package foo_test` may not.
 *  7. `is_cross_file` is set from the two file ids (`target.file_id !== source.file_id ? 1 : 0`),
 *     not hard-coded, so a same-directory cross-file binding is recorded as cross-file.
 *
 * ## Why the withdrawal policy is REMOVED on restore
 *
 * Idempotence. The selection predicate is "carries a withdrawn-/refused- policy AND is unbound", so a
 * restored row that kept its withdrawal policy would be re-selected on the next run and stamped
 * again. Removing the policy keys makes the second run select nothing — which is the only way to know
 * the pass converged rather than merely ran.
 */

import { goPackageDirForSpecifier } from "./go-module"

export const GO_SAME_PACKAGE_REBIND_POLICY = "rebind-go-same-package"

/** Policies this pass may repair. Deliberately explicit: a new guard must opt IN, not be swept up. */
export const GO_REPAIRABLE_POLICIES = [
  "refused-r1-bare-leaf-unscoped",
  "withdrawn-go-bare-name-other-package",
  "withdrawn-go-qualified-wrong-package",
  "withdrawn-go-qualified-external",
] as const

/** Symbol kinds that live in a Go package scope. Fields/methods/module pseudo-symbols are NOT. */
export const GO_PACKAGE_SCOPE_KINDS = [
  "function",
  "struct",
  "constant",
  "variable",
  "type",
  "interface",
] as const

export interface GoSamePackageRebindOutcome {
  /** Unbound rows carrying a repairable policy. */
  scanned: number
  /** Rows restored to a declaration in the caller's own package (all three rebind kinds below). */
  rebound: number
  /** Of `rebound`: bare name matched the caller's own package clause. */
  reboundBare: number
  /** Of `rebound`: bare name reached through `import .` of the caller's own directory. */
  reboundDotImport: number
  /** Of `rebound`: dotted self-import `foo.X` naming clause `foo` from a `package foo_test` file. */
  reboundNamedSelfImport: number
  /** Rows whose name has no declaration in the caller's directory — correctly left refused. */
  noSamePackageCandidate: number
  /** Rows whose name has MORE THAN ONE declaration there — left alone, ambiguity not resolved. */
  ambiguous: number
  /** Rows skipped because the expression is qualified (dotted) and is not an admissible self-import. */
  skippedQualified: number
  /** Rows skipped because a production file would have to name a test-file declaration. */
  skippedProductionToTest: number
  /** Rows skipped because the only same-directory declaration is in a different package clause. */
  skippedPackageMismatch: number
}

interface Candidate {
  id: string
  fileId: string
  /** `is_test_file` of the declaring file (0/1). */
  test: number
  clause: string
  kind: string
  lineStart: number
  lineEnd: number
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
    reboundBare: 0,
    reboundDotImport: 0,
    reboundNamedSelfImport: 0,
    noSamePackageCandidate: 0,
    ambiguous: 0,
    skippedQualified: 0,
    skippedProductionToTest: 0,
    skippedPackageMismatch: 0,
  }

  /** file id -> project-relative directory (the Go package). "" is the module root, itself a package. */
  const dirOfFile = new Map<string, string>()
  /** file id -> is_test_file (0/1). */
  const isTestFile = new Map<string, number>()
  for (const r of rawDb
    .prepare(
      `SELECT id, relative_path, COALESCE(is_test_file,0) AS is_test
         FROM brain_file WHERE project_id = ? AND COALESCE(language,'') = 'go'`,
    )
    .all(projectId) as any[]) {
    const p = String(r.relative_path ?? "")
    const i = p.lastIndexOf("/")
    dirOfFile.set(String(r.id), i < 0 ? "" : p.slice(0, i))
    isTestFile.set(String(r.id), Number(r.is_test) === 1 ? 1 : 0)
  }

  /** Go module identity persisted by the indexer; absent means import paths cannot be normalized. */
  let modulePath = ""
  let moduleDir = ""
  try {
    const meta = rawDb
      .prepare(
        `SELECT key, value FROM brain_project_meta
          WHERE project_id = ? AND key IN ('go_module_path','go_module_dir')`,
      )
      .all(projectId) as any[]
    modulePath = String(meta.find((m) => m.key === "go_module_path")?.value ?? "")
    moduleDir = String(meta.find((m) => m.key === "go_module_dir")?.value ?? "")
  } catch {
    // A store without the meta table has no module identity: import normalization degrades to the
    // suffix fallback below and the two narrow import exceptions simply do not fire.
  }
  const hasModuleIdentity = modulePath.length > 0

  /**
   * Normalize an import specifier to the project-relative directory it names.
   * With module identity: `goPackageDirForSpecifier` maps inside-module paths only (an external path
   * returns null, never a guessed directory). Without it: a narrow suffix fallback for the two
   * import exceptions — an import path that ends with `/<dir>` can only be used as a candidate
   * when the module path is unknown; with a module path an external lookalike is NOT admitted.
   */
  const importDir = (importPath: string, dir: string): string | null => {
    const spec = importPath.trim()
    if (spec.length === 0) return null
    if (hasModuleIdentity) return goPackageDirForSpecifier(spec, { modulePath, moduleDir })
    if (dir.length === 0) return null
    if (spec === dir || spec.endsWith("/" + dir)) return dir
    return null
  }

  /** Import facts per file: named qualifiers (with normalized dir) and dot imports. */
  const namedImports = new Map<string, Array<{ qualifier: string; dir: string | null }>>()
  const dotImports = new Map<string, Array<{ dir: string | null }>>()
  for (const r of rawDb
    .prepare(
      `SELECT i.file_id AS fid, i.imported_name AS n, i.imported_as AS a, i.import_path AS p
         FROM brain_import i JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language,'') = 'go'`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.fid)
    const dir = dirOfFile.get(fid)
    const importedAs = String(r.a ?? "")
    const importedName = String(r.n ?? "")
    const path = String(r.p ?? "")
    if (importedAs === "_") continue // blank import: no name in scope
    if (importedAs === ".") {
      const list = dotImports.get(fid) ?? (dotImports.set(fid, []), dotImports.get(fid)!)
      list.push({ dir: importDir(path, dir ?? "") })
      continue
    }
    const qualifier = importedAs.length > 0 ? importedAs : importedName
    if (qualifier.length === 0) continue
    const list = namedImports.get(fid) ?? (namedImports.set(fid, []), namedImports.get(fid)!)
    list.push({ qualifier, dir: importDir(path, dir ?? "") })
  }

  // ── Package clauses: one `module` pseudo-symbol per Go file ─────────────────────────────────
  const clauseByFile = new Map<string, string>()
  /** file id -> function/method body ranges, for excluding nested declarations. */
  const fnRanges = new Map<string, Array<{ id: string; s: number; e: number }>>()
  const allSymbols: Array<{
    id: string
    fid: string
    name: string
    kind: string
    owner: string | null
    ls: number
    le: number
  }> = []
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.file_id AS fid, s.name AS n, s.symbol_type AS st,
              s.owner_symbol_id AS os, s.line_start AS ls, s.line_end AS le
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND COALESCE(f.language,'') = 'go'`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.fid)
    const sym = {
      id: String(r.id),
      fid,
      name: String(r.n ?? ""),
      kind: String(r.st ?? ""),
      owner: r.os == null ? null : String(r.os),
      ls: Number(r.ls ?? 0),
      le: Number(r.le ?? 0),
    }
    allSymbols.push(sym)
    if (sym.kind === "module") {
      if (sym.name.length > 0 && !clauseByFile.has(fid)) clauseByFile.set(fid, sym.name)
    } else if (sym.kind === "function" || sym.kind === "method") {
      const list = fnRanges.get(fid) ?? (fnRanges.set(fid, []), fnRanges.get(fid)!)
      list.push({ id: sym.id, s: sym.ls, e: sym.le })
    }
  }
  const isNestedInFn = (id: string, fid: string, ls: number, le: number): boolean => {
    const ranges = fnRanges.get(fid)
    if (!ranges) return false
    for (const f of ranges) {
      if (f.id !== id && ls >= f.s && le <= f.e) return true
    }
    return false
  }

  const packageScopeKinds = new Set<string>(GO_PACKAGE_SCOPE_KINDS)
  /** "<dir>\0<clause>\0<name>" -> package-scope, non-owned, non-nested candidates. */
  const decls = new Map<string, Candidate[]>()
  /** "<dir>\0<name>" -> same candidates regardless of clause (used to recognise a clause mismatch). */
  const declsByName = new Map<string, Candidate[]>()
  for (const sym of allSymbols) {
    if (!packageScopeKinds.has(sym.kind)) continue
    if (sym.owner !== null) continue
    const dir = dirOfFile.get(sym.fid)
    if (dir === undefined) continue
    if (sym.name.length === 0) continue
    if (isNestedInFn(sym.id, sym.fid, sym.ls, sym.le)) continue
    const cand: Candidate = {
      id: sym.id,
      fileId: sym.fid,
      test: isTestFile.get(sym.fid) ?? 0,
      clause: clauseByFile.get(sym.fid) ?? "",
      kind: sym.kind,
      lineStart: sym.ls,
      lineEnd: sym.le,
    }
    const key = `${dir}\u0000${cand.clause}\u0000${sym.name}`
    const list = decls.get(key) ?? (decls.set(key, []), decls.get(key)!)
    list.push(cand)
    const key2 = `${dir}\u0000${sym.name}`
    const list2 = declsByName.get(key2) ?? (declsByName.set(key2, []), declsByName.get(key2)!)
    list2.push(cand)
  }

  const policyFilter = GO_REPAIRABLE_POLICIES.map(() => "?").join(",")
  const fileFilter =
    opts.onlySourceFileIds && opts.onlySourceFileIds.length > 0
      ? `AND sf.id IN (${opts.onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name, sf.id AS sfid,
              COALESCE(json_extract(r.metadata,'$.qualifiedType'),'') AS qt,
              COALESCE(json_extract(r.metadata,'$.selectorText'),'') AS se,
              COALESCE(json_extract(r.metadata,'$.selectorExpression'),'') AS sx,
              COALESCE(json_extract(r.metadata,'$.callExpression'),'') AS ce,
              COALESCE(json_extract(r.metadata,'$.typeExpression'),'') AS te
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
   * `is_cross_file` is DERIVED from the source and target file ids — never hard-coded.
   */
  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = ?,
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
    const sfid = String(r.sfid)
    const dir = dirOfFile.get(sfid)
    const name = String(r.name ?? "")
    if (dir === undefined || name.length === 0) {
      out.noSamePackageCandidate++
      continue
    }
    const srcClause = clauseByFile.get(sfid) ?? ""
    const srcTest = isTestFile.get(sfid) === 1

    const qt = String(r.qt ?? "").trim()
    const others = [r.se, r.sx, r.ce, r.te].map((x) => String(x ?? "").trim())
    const otherDotted = others.some((x) => x.includes("."))
    const anyDotted = qt.includes(".") || otherDotted

    if (anyDotted) {
      // ── Exception: named self-import `foo.X` from `package foo_test` importing `foo` ─────────
      // Only a dotted `qualifiedType` is admissible (the only expression shape proven by source
      // for this exception). The import must name THIS directory and the target clause must be
      // the qualifier; a `foo_test` file importing `foo` is a legal Go external test.
      const base = qt.includes(".") ? qt.slice(0, qt.indexOf(".")) : ""
      if (
        qt.includes(".") &&
        !otherDotted &&
        base.length > 0 &&
        srcTest &&
        srcClause === `${base}_test` &&
        (namedImports.get(sfid) ?? []).some((im) => im.qualifier === base && im.dir === dir)
      ) {
        const cands = (decls.get(`${dir}\u0000${base}\u0000${name}`) ?? []).filter((c) => c.test === 0)
        if (cands.length === 1) {
          const c = cands[0]!
          const crossFile = c.fileId !== sfid ? 1 : 0
          if (Number(bind.run(c.id, crossFile, now, r.id, projectId)?.changes ?? 0) > 0) {
            out.rebound++
            out.reboundNamedSelfImport++
          }
          continue
        }
      }
      out.skippedQualified++
      continue
    }

    // ── Bare name: the caller's own package scope only ───────────────────────────────────────
    let cands = decls.get(`${dir}\u0000${srcClause}\u0000${name}`) ?? []
    let viaDotImport = false
    if (cands.length === 0 && srcClause.endsWith("_test")) {
      const targetClause = srcClause.slice(0, -5)
      const hasDotImport = (dotImports.get(sfid) ?? []).some((im) => im.dir === dir)
      if (hasDotImport && targetClause.length > 0) {
        // A dot import imports the package under test's non-test build: test declarations are NOT
        // visible through it.
        const dotCands = (decls.get(`${dir}\u0000${targetClause}\u0000${name}`) ?? []).filter(
          (c) => c.test === 0,
        )
        if (dotCands.length > 0) {
          cands = dotCands
          viaDotImport = true
        }
      }
    }

    // Production files cannot name test-only declarations: filter them BEFORE uniqueness so a
    // test decl is never a competing or selected candidate for a production source.
    if (cands.length > 0 && !srcTest) {
      const prodCands = cands.filter((c) => c.test === 0)
      if (prodCands.length === 0) {
        out.skippedProductionToTest++
        continue
      }
      cands = prodCands
    }

    if (cands.length === 0) {
      // Same name elsewhere in the directory under another clause: a package clause mismatch, not
      // "no declaration here". The two import exceptions above are the only cross-clause bridges.
      const cross = declsByName.get(`${dir}\u0000${name}`) ?? []
      if (cross.length > 0) out.skippedPackageMismatch++
      else out.noSamePackageCandidate++
      continue
    }
    // AMBIGUITY IS NEVER RESOLVED BY PICKING A WINNER — the rule that fixed the field table applies
    // here one channel over.
    if (cands.length > 1) {
      out.ambiguous++
      continue
    }
    const c = cands[0]!
    const crossFile = c.fileId !== sfid ? 1 : 0
    if (Number(bind.run(c.id, crossFile, now, r.id, projectId)?.changes ?? 0) > 0) {
      out.rebound++
      if (viaDotImport) out.reboundDotImport++
      else out.reboundBare++
    }
  }
  return out
}
