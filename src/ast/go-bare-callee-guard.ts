/**
 * GO — A BARE NAME CANNOT NAME ANOTHER PACKAGE'S DECLARATION.
 *
 * THE RULE IS THE LANGUAGE'S, NOT A POLICY. Go's scoping admits a bare identifier from the file
 * block, then the package block. Another package is not in that chain at all: you reach it
 * through its qualifier (`pkg.Leaf`), never by its leaf alone. So a row whose recorded expression
 * is BARE (`Snapshot{}`, `NodeID()`, `RegisteredCommands`) and whose bound target lives in a
 * DIFFERENT package directory is not "unlikely" or "lower confidence" — it names something the
 * program cannot reach. The binding is refuted by the grammar.
 *
 * WHY THIS IS A SEPARATE GUARD FROM `go-qualified-external-guard.ts`, which already computes the
 * same refutation. That guard's `refuteGoBinding` returns three reasons, and it WITHDRAWS only
 * `qualified-by-external-import`; `qualified-for-another-package` is counted for a later arm, and
 * `bare-callee-outside-its-package` falls through to `noProof` — the branch has no `if`, so the
 * reason is computed, discarded, and the row keeps a binding the language forbids.
 *
 * MEASURED on consul at HEAD (2,440 Go files, 176,409 resolved Go->Go rows, quiescent store):
 *   admitted by the rule                 47,747
 *   bare-callee-outside-its-package       5,156   <-- refuted, and NOTHING withdrew them
 *   noExpression                         123,506   (untouched: no proof, so no action)
 *
 * CONFIRMED AGAINST SOURCE, not just against the store:
 *   agent/featuregate/store_test.go:20  `store.Publish(Snapshot{...})`
 *     bound to acl/MockAuthorizer.go:234 `func (m *MockAuthorizer) Snapshot(...)`
 *     `Snapshot` is declared in the CALLER'S OWN package (agent/featuregate/store.go:34), so the
 *     leaf alone was matched against a same-named METHOD in a different package.
 *
 * WHAT IT REFUSES TO TOUCH, and why each is not a missed case:
 *   - a row with NO recorded expression              -> no shape, so no proof (`noExpression`)
 *   - an expression with a dot (`.`) or a colon       -> a qualified or selector access, which is
 *     the OTHER guards' question; this one only owns the bare shape
 *   - a target in the SAME package directory          -> admitted, the ordinary case
 *   - a row already unresolved                        -> nothing to withdraw
 *
 * It never invents a target, never rewrites one, and only ever clears a binding.
 */
import { refuteGoBinding, type GoFileImport } from "./go-package-locality"

export interface GoBareCalleeWithdrawal {
  /** Rows that carried a recorded expression and a resolved target. */
  scanned: number
  /** Rows whose binding this guard cleared. */
  withdrawn: number
  /** Rows refuted by the SAME-LANGUAGE rule but for a qualified shape (not this guard's rows). */
  qualifiedOtherArm: number
  /** Rows the rule ADMITS (same package directory). */
  admitted: number
  /** Rows with no recorded expression: no shape, so no proof, so no action. */
  noExpression: number
  /** Rows whose target is not in a project file, so no package directory can be compared. */
  noTargetDir: number
}

const WITHDRAW_REASON = "go-bare-name-outside-its-package"

export function withdrawGoBareCalleeBindings(
  rawDb: any,
  projectId: string,
  packageDirOf: (importPath: string) => string | null,
): GoBareCalleeWithdrawal {
  const out: GoBareCalleeWithdrawal = {
    scanned: 0,
    withdrawn: 0,
    qualifiedOtherArm: 0,
    admitted: 0,
    noExpression: 0,
    noTargetDir: 0,
  }

  // The qualifier -> import mapping, per file. Same shape the sibling guard builds, because a
  // REFUSAL must not depend on a different import model than the one that produced the bindings.
  const importsByFile = new Map<string, GoFileImport[]>()
  for (const r of rawDb
    .prepare(
      `SELECT i.file_id AS fid, i.imported_as AS alias, i.import_path AS path, i.is_external AS ext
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

  // EVERY expression key the Go lane publishes. A row is judgeable when ANY of them is present,
  // and the FIRST present one is the expression — the fields are alternative spellings of one
  // fact, not three facts, so precedence (type, then call, then selector) is a tie-break.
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
              '$.bindingPolicy', 'withdrawn-go-bare-name-other-package',
              '$.bindingBasis', 'package-locality',
              '$.reasonCode', ?,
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
    const sp = String(r.sp ?? "")
    const tp = String(r.tp ?? "")
    if (sp.length === 0 || tp.length === 0) {
      out.noTargetDir++
      continue
    }
    const reason = refuteGoBinding({
      expression: expr,
      sourcePackageDir: dir(sp),
      boundPackageDir: dir(tp),
      imports: importsByFile.get(String(r.sfid)) ?? [],
      packageDirOf,
    })
    if (reason === null) {
      out.admitted++
      continue
    }
    if (reason !== "bare-callee-outside-its-package") {
      // The qualified arms belong to the sibling guards; counting them here keeps the two
      // populations distinguishable instead of silently overlapping.
      out.qualifiedOtherArm++
      continue
    }
    withdraw.run(WITHDRAW_REASON, now, r.id, projectId)
    out.withdrawn++
  }
  return out
}
