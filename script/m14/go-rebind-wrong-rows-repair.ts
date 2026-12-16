#!/usr/bin/env -S npx tsx
/**
 * GO — UNDO THE WRONGLY-BOUND ROWS OF `applyGoSamePackageRebind` (the 8,495-row repair).
 *
 * ## What this is for
 *
 * `src/ast/go-same-package-rebind.ts` v1 rebound any unbound Go row whose leaf name was declared
 * exactly once in the caller's directory — over EVERY symbol kind, ignoring the expression shape,
 * ignoring owner/nesting, ignoring the package clause, and ignoring the production→test direction.
 * MEASURED on the nomad store: 15,210 rows carry `bindingBasis='go-same-package-scope'`; **8,495 of
 * them are provably wrong** under Go scoping. The fixed pass binds only sound shapes, but it never
 * re-selects an already-bound row, so the wrong ones must be un-bound explicitly. That is this
 * script — kept SEPARATE from the pass so the pass stays a pure binder.
 *
 * ## The predicate (any ONE of these makes a row provably wrong; the row is un-bound)
 *
 *   1. `go-qualified-name-not-imported-package`
 *      A dotted `qualifiedType` whose qualifier is not an imported package naming the target's
 *      directory (or is not imported at all). A qualified name can never be satisfied by a
 *      same-directory declaration. 2,673 rows after exception/prod→test precedence.
 *   2. `go-selector-member-has-no-receiver-evidence`
 *      A dotted selector expression (`selectorText` / `selectorExpression` / …) whose target is a
 *      `property` or `method` and whose row carries no `receiverType` evidence. A field/method is
 *      reached through a value; the pass bound it by spelling alone. 5,240 rows.
 *   3. `go-selector-names-package-scope-from-a-value-receiver`
 *      A dotted selector expression whose target is package-scope (function/struct/…) — the base is
 *      a local or receiver value, NOT a package qualifier. 342 rows.
 *   4. `go-member-target-not-package-scope`
 *      A bare row whose target is a `property` or `method`. Go package scope holds no fields or
 *      methods. 219 rows.
 *   5. `go-production-source-cannot-name-a-test-declaration`
 *      Source `is_test_file=0`, target `is_test_file=1`. A production file cannot name a `_test.go`
 *      declaration. 21 rows (also inside sets 1-2; precedence gives them this code).
 *
 * ## What is deliberately NOT touched
 *
 *   - **The 23 admissible exceptions** proven at source: 22 dotted `X_test` named self-import rows in
 *     `client/servers/manager_test.go` (`servers.Manager` / `servers.Server` → `client/servers/manager.go`),
 *     and 1 dot-import row (`client/state/upgrade_int_test.go` `StateDB` → `client/state/interface.go`).
 *   - **The 6,692 sound bound rows** (bare/package-scope, same clause, not prod→test, not nested).
 *   - Rows bound by any other basis, and rows already unbound.
 *
 * ## What it writes
 *
 *   target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
 *   metadata: bindingPolicy='withdrawn-go-same-package-rebind-wrong',
 *             reasonCode=<one of the five above>, withdrawnAt=<ms>,
 *             withdrawnFromBasis='go-same-package-scope', withdrawnTarget=<old target id>,
 *             and bindingBasis / reboundAt / reasonCode removed and re-set.
 *   `withdrawn-go-same-package-rebind-wrong` is a `withdrawn-` policy (the taxonomy's by-design
 *   family) and is NOT in `GO_REPAIRABLE_POLICIES`, so the fixed rebind pass will not re-pick it and
 *   a census counts it as a named decision, not a gap.`refusedTarget` / `withdrawnTarget` records
 *   the symbol the wrong binding named.
 *
 * ## Usage
 *
 *   npx tsx script/m14/go-rebind-wrong-rows-repair.ts                  # dry-run (read-only)
 *   npx tsx script/m14/go-rebind-wrong-rows-repair.ts --apply          # write
 *   npx tsx script/m14/go-rebind-wrong-rows-repair.ts [--apply] <db>   # explicit store
 *
 * Default is DRY-RUN and opens the store read-only. `--apply` wraps every update in one transaction
 * and is IDEMPOTENT: after it runs, the selection predicate matches zero rows.
 */
import Database from "better-sqlite3"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { goPackageDirForSpecifier } from "../../src/ast/go-module"

export const WRONG_REBIND_POLICY = "withdrawn-go-same-package-rebind-wrong"
export const WRONG_REBIND_BASIS = "go-same-package-scope"
export const WRONG_REBIND_REASONS = {
  dottedNotImported: "go-qualified-name-not-imported-package",
  selectorMember: "go-selector-member-has-no-receiver-evidence",
  selectorPkgScope: "go-selector-names-package-scope-from-a-value-receiver",
  bareMember: "go-member-target-not-package-scope",
  prodToTest: "go-production-source-cannot-name-a-test-declaration",
} as const

const PKG_SCOPE_KINDS = new Set(["function", "struct", "constant", "variable", "type", "interface"])

export interface WrongRebindRow {
  id: string
  reason: string
  sourcePath: string
  targetName: string
  targetKind: string
  targetPath: string
  targetId: string
  expression: string
}

export interface WrongRebindCensus {
  boundTotal: number
  wrong: number
  admissible: number
  sound: number
  byReason: Record<string, number>
  rows: WrongRebindRow[]
}

interface ClassifyContext {
  dirOf: Map<string, string>
  isTest: Map<string, number>
  clauseOf: Map<string, string>
  rangeOf: Map<string, Array<{ id: string; s: number; e: number }>>
  namedImports: Map<string, Array<{ qualifier: string; dir: string | null }>>
  dotImports: Map<string, Array<string | null>>
  candidates: Map<string, any[]>
}

function buildContext(db: any, pid: string): ClassifyContext {
  const dirOf = new Map<string, string>()
  const isTest = new Map<string, number>()
  for (const r of db
    .prepare(
      `SELECT id, relative_path, COALESCE(is_test_file,0) AS t FROM brain_file
        WHERE project_id=? AND COALESCE(language,'')='go'`,
    )
    .all(pid) as any[]) {
    const p = String(r.relative_path ?? "")
    const i = p.lastIndexOf("/")
    dirOf.set(String(r.id), i < 0 ? "" : p.slice(0, i))
    isTest.set(String(r.id), Number(r.t) === 1 ? 1 : 0)
  }
  let modulePath = ""
  let moduleDir = ""
  try {
    const meta = db
      .prepare(
        `SELECT key, value FROM brain_project_meta WHERE project_id=? AND key IN ('go_module_path','go_module_dir')`,
      )
      .all(pid) as any[]
    modulePath = String(meta.find((m) => m.key === "go_module_path")?.value ?? "")
    moduleDir = String(meta.find((m) => m.key === "go_module_dir")?.value ?? "")
  } catch {
    // no meta: degrade to suffix fallback
  }
  const importDir = (importPath: string, dir: string): string | null => {
    if (importPath.trim().length === 0) return null
    if (modulePath.length > 0) return goPackageDirForSpecifier(importPath, { modulePath, moduleDir })
    if (dir.length === 0) return null
    return importPath === dir || importPath.endsWith("/" + dir) ? dir : null
  }
  const namedImports = new Map<string, Array<{ qualifier: string; dir: string | null }>>()
  const dotImports = new Map<string, Array<string | null>>()
  for (const r of db
    .prepare(
      `SELECT i.file_id fid, i.imported_name n, i.imported_as a, i.import_path p
         FROM brain_import i JOIN brain_file f ON f.id=i.file_id
        WHERE f.project_id=? AND COALESCE(f.language,'')='go'`,
    )
    .all(pid) as any[]) {
    const fid = String(r.fid)
    const a = String(r.a ?? "")
    const n = String(r.n ?? "")
    const p = String(r.p ?? "")
    if (a === "_") continue
    if (a === ".") {
      const list = dotImports.get(fid) ?? (dotImports.set(fid, []), dotImports.get(fid)!)
      list.push(importDir(p, dirOf.get(fid) ?? ""))
      continue
    }
    const qualifier = a.length > 0 ? a : n
    if (qualifier.length === 0) continue
    const list = namedImports.get(fid) ?? (namedImports.set(fid, []), namedImports.get(fid)!)
    list.push({ qualifier, dir: importDir(p, dirOf.get(fid) ?? "") })
  }
  const clauseOf = new Map<string, string>()
  const rangeOf = new Map<string, Array<{ id: string; s: number; e: number }>>()
  const symbols: any[] = []
  for (const r of db
    .prepare(
      `SELECT s.id id, s.file_id fid, s.name n, s.symbol_type st, s.owner_symbol_id os,
              s.line_start ls, s.line_end le
         FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
        WHERE s.project_id=? AND COALESCE(f.language,'')='go'`,
    )
    .all(pid) as any[]) {
    symbols.push(r)
    const fid = String(r.fid)
    if (String(r.st) === "module") {
      if (!clauseOf.has(fid)) clauseOf.set(fid, String(r.n ?? ""))
    } else if (String(r.st) === "function" || String(r.st) === "method") {
      const list = rangeOf.get(fid) ?? (rangeOf.set(fid, []), rangeOf.get(fid)!)
      list.push({ id: String(r.id), s: Number(r.ls), e: Number(r.le) })
    }
  }
  const nested = (id: string, fid: string, ls: number, le: number): boolean => {
    for (const f of rangeOf.get(fid) ?? []) if (f.id !== id && ls >= f.s && le <= f.e) return true
    return false
  }
  const candidates = new Map<string, any[]>()
  for (const s of symbols) {
    const kind = String(s.st)
    if (!PKG_SCOPE_KINDS.has(kind) || s.os !== null) continue
    const fid = String(s.fid)
    const dir = dirOf.get(fid)
    if (dir === undefined) continue
    if (nested(String(s.id), fid, Number(s.ls), Number(s.le))) continue
    const key = `${dir}\u0000${clauseOf.get(fid) ?? ""}\u0000${String(s.n)}`
    const list = candidates.get(key) ?? (candidates.set(key, []), candidates.get(key)!)
    list.push({ id: String(s.id), fid, test: isTest.get(fid) ?? 0, kind })
  }
  return { dirOf, isTest, clauseOf, rangeOf, namedImports, dotImports, candidates }
}

/** Classify every bound row of the pass: wrong (with reason), admissible exception, or sound. */
export function classifyWrongRebinds(db: any, pid: string): WrongRebindCensus {
  const ctx = buildContext(db, pid)
  const rows = db
    .prepare(
      `SELECT r.id rid, r.metadata md, r.target_symbol_id tid, r.target_external tname,
              sf.id sfid, sf.relative_path sp, tf.id tfid, tf.relative_path tp,
              ts.name tn, ts.symbol_type st, ts.owner_symbol_id os,
              ts.line_start ls, ts.line_end le
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id=r.source_symbol_id
         JOIN brain_file  sf ON sf.id=ss.file_id
         JOIN brain_symbol ts ON ts.id=r.target_symbol_id
         JOIN brain_file  tf ON tf.id=ts.file_id
        WHERE r.project_id=? AND json_extract(r.metadata,'$.bindingBasis')=?
          AND r.target_symbol_id IS NOT NULL`,
    )
    .all(pid, WRONG_REBIND_BASIS) as any[]

  const out: WrongRebindCensus = {
    boundTotal: rows.length,
    wrong: 0,
    admissible: 0,
    sound: 0,
    byReason: {},
    rows: [],
  }
  for (const r of rows) {
    const m = JSON.parse(String(r.md ?? "{}"))
    const qt = String(m.qualifiedType ?? "").trim()
    const se = String(m.selectorText ?? "").trim()
    const sx = String(m.selectorExpression ?? "").trim()
    const ce = String(m.callExpression ?? "").trim()
    const te = String(m.typeExpression ?? "").trim()
    const fields = [qt, se, sx, ce, te]
    const anyDot = fields.some((x) => x.includes("."))
    const otherDot = [se, sx, ce, te].some((x) => x.includes("."))
    const sfid = String(r.sfid)
    const tfid = String(r.tfid)
    const dir = ctx.dirOf.get(sfid)!
    const tdir = ctx.dirOf.get(tfid)!
    const srcClause = ctx.clauseOf.get(sfid) ?? ""
    const tgtClause = ctx.clauseOf.get(tfid) ?? ""
    const srcTest = ctx.isTest.get(sfid) ?? 0
    const tgtTest = ctx.isTest.get(tfid) ?? 0
    const pkgScope = PKG_SCOPE_KINDS.has(String(r.st)) && r.os === null
    const ls = Number(r.ls)
    const le = Number(r.le)
    const nested = (ctx.rangeOf.get(tfid) ?? []).some(
      (f) => f.id !== String(r.tid) && ls >= f.s && le <= f.e,
    )
    const base = qt.includes(".") ? qt.slice(0, qt.indexOf(".")) : ""

    // ── the 23 admissible exceptions (proven at source) ──────────────────────────────────────
    if (
      qt.includes(".") &&
      !otherDot &&
      base.length > 0 &&
      srcTest === 1 &&
      srcClause === `${base}_test` &&
      (ctx.namedImports.get(sfid) ?? []).some((im) => im.qualifier === base && im.dir === dir)
    ) {
      const c = (ctx.candidates.get(`${dir}\u0000${base}\u0000${String(r.tn)}`) ?? []).filter(
        (x) => x.test === 0,
      )
      if (c.length === 1) {
        out.admissible++
        continue
      }
    }
    if (
      !anyDot &&
      pkgScope &&
      !nested &&
      srcClause !== tgtClause &&
      srcClause.endsWith("_test")
    ) {
      const targetClause = srcClause.slice(0, -5)
      if (
        (ctx.dotImports.get(sfid) ?? []).some((d) => d === dir) &&
        tgtClause === targetClause
      ) {
        out.admissible++
        continue
      }
    }

    // ── provably wrong? ───────────────────────────────────────────────────────────────────────
    const prodToTest = srcTest === 0 && tgtTest === 1
    const isWrong =
      anyDot || !pkgScope || prodToTest || srcClause !== tgtClause || (nested && pkgScope)
    if (!isWrong) {
      out.sound++
      continue
    }
    let reason: string
    if (prodToTest) reason = WRONG_REBIND_REASONS.prodToTest
    else if (qt.includes(".") && !otherDot) reason = WRONG_REBIND_REASONS.dottedNotImported
    else if (pkgScope) reason = WRONG_REBIND_REASONS.selectorPkgScope
    else if (anyDot) reason = WRONG_REBIND_REASONS.selectorMember
    else reason = WRONG_REBIND_REASONS.bareMember
    out.wrong++
    out.byReason[reason] = (out.byReason[reason] ?? 0) + 1
    out.rows.push({
      id: String(r.rid),
      reason,
      sourcePath: String(r.sp),
      targetName: String(r.tn),
      targetKind: String(r.st),
      targetPath: String(r.tp),
      targetId: String(r.tid),
      expression: [qt, se, sx, ce, te].find((x) => x.length > 0) ?? "",
    })
  }
  return out
}

/** Apply the repair: un-bind every provably-wrong row and write the named disposition. */
export function applyWrongRebindRepair(db: any, pid: string, now = Date.now()): WrongRebindCensus & { applied: number } {
  const census = classifyWrongRebinds(db, pid)
  const update = db.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL,
            is_cross_file = 0,
            is_cross_language = 0,
            metadata = json_set(
              json_remove(COALESCE(metadata,'{}'), '$.bindingBasis', '$.reboundAt', '$.reasonCode'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.withdrawnFromBasis', ?,
              '$.withdrawnTarget', ?,
              '$.withdrawnAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  let applied = 0
  const tx = db.transaction(() => {
    for (const row of census.rows) {
      const n = Number(
        update.run(
          WRONG_REBIND_POLICY,
          row.reason,
          WRONG_REBIND_BASIS,
          row.targetId,
          now,
          row.id,
          pid,
        )?.changes ?? 0,
      )
      applied += n
    }
  })
  tx()
  return { ...census, applied }
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
function main(): void {
  const args = process.argv.slice(2)
  const apply = args.includes("--apply")
  const dbArg = args.find((a) => !a.startsWith("--"))
  const dbPath =
    dbArg ?? ".tmp-go-whole/data/projects/a34162e6b12cabecb3e7286e0bce59652cbf1331/brain.db"
  const db = new Database(dbPath, apply ? {} : { readonly: true })
  db.pragma("busy_timeout = 30000")
  const pid =
    (db.prepare(`SELECT project_id FROM brain_project_meta LIMIT 1`).get() as any)?.project_id ??
    (db.prepare(`SELECT project_id FROM brain_relationship LIMIT 1`).get() as any).project_id

  const census = classifyWrongRebinds(db, pid)
  console.log("GO — WRONG-REBIND UNDO (go-same-package-rebind v1)")
  console.log(`store: ${dbPath}`)
  console.log(`project: ${pid}`)
  console.log("")
  console.log(`bound rows with basis '${WRONG_REBIND_BASIS}': ${census.boundTotal}`)
  console.log(`  provably wrong (to un-bind): ${census.wrong}`)
  console.log(`  admissible exceptions kept:  ${census.admissible}`)
  console.log(`  sound (kept):                ${census.sound}`)
  console.log("")
  console.log("  by reason:")
  for (const [reason, n] of Object.entries(census.byReason).sort((a, b) => b[1] - a[1])) {
    console.log(`    ${String(n).padStart(5)}  ${reason}`)
  }
  console.log("")
  const sample = (reason: string) => census.rows.find((r) => r.reason === reason)
  for (const [label, reason] of [
    ["dotted qualifiedType", WRONG_REBIND_REASONS.dottedNotImported],
    ["selector->member", WRONG_REBIND_REASONS.selectorMember],
    ["selector->package-scope", WRONG_REBIND_REASONS.selectorPkgScope],
    ["bare->member", WRONG_REBIND_REASONS.bareMember],
    ["prod->test", WRONG_REBIND_REASONS.prodToTest],
  ] as const) {
    const r = sample(reason)
    if (r) {
      console.log(
        `  ${label.padEnd(24)} ${r.sourcePath}  ${r.expression || r.targetName}  ->  ${r.targetName}(${r.targetKind}) @${r.targetPath}`,
      )
    }
  }
  console.log("")

  if (!apply) {
    console.log("DRY-RUN — nothing written. Re-run with --apply to un-bind these rows.")
    db.close()
    return
  }

  const countPolicy = () =>
    Number(
      (db
        .prepare(
          `SELECT COUNT(*) n FROM brain_relationship
            WHERE project_id=? AND target_symbol_id IS NULL
              AND json_extract(metadata,'$.bindingPolicy')=?`,
        )
        .get(pid, WRONG_REBIND_POLICY) as any).n,
    )
  // `withdrawn-go-same-package-rebind-wrong` is cumulative across runs: the second run has
  // nothing new to un-bind (census.wrong === 0) while the earlier rows still carry the policy.
  // Compare the DELTA, not the running total, so a converged re-run reports PASS.
  const policyBefore = countPolicy()
  const result = applyWrongRebindRepair(db, pid)
  const after = classifyWrongRebinds(db, pid)
  console.log(`APPLIED: ${result.applied} rows un-bound with policy '${WRONG_REBIND_POLICY}'`)
  console.log(
    `  after: bound=${after.boundTotal} wrong=${after.wrong} admissible=${after.admissible} sound=${after.sound}`,
  )
  const policyCount = countPolicy()
  console.log(`  rows carrying '${WRONG_REBIND_POLICY}': ${policyCount} (was ${policyBefore}, delta ${policyCount - policyBefore})`)
  if (
    result.applied !== census.wrong ||
    after.wrong !== 0 ||
    policyCount - policyBefore !== result.applied
  ) {
    console.log(
      `RESULT: FAIL — applied=${result.applied} expected=${census.wrong} residualWrong=${after.wrong} policyDelta=${policyCount - policyBefore}`,
    )
    db.close()
    process.exit(1)
  }
  // Independent idempotence check: a re-classify finds nothing, and a second apply would be a no-op.
  const second = classifyWrongRebinds(db, pid)
  console.log(`  IDEMPOTENT: re-classify wrong=${second.wrong} (expected 0)`)
  console.log("RESULT: PASS")
  db.close()
}

// Run the CLI only when executed directly, so the falsifier can import the classifier.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
