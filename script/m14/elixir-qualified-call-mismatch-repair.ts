#!/usr/bin/env -S npx tsx
/**
 * ELIXIR — UNDO THE MODULE-OWNER MISMATCH BINDINGS left by `applyElixirQualifiedCallRebind`.
 *
 * ## Why this is separate from the pass
 *
 * The pass binds unbound module-qualified rows (`Module.fun/arity`) to the unique leaf declaration
 * in the named module's file. Its v1 leaf query was `(file_id, name)` only and never checked the
 * leaf's OWNER module; the owner check is now in the pass (`keptOwnerMismatch`), but the pass never
 * re-selects an already-bound row, so the 10 rows it mis-bound must be un-bound explicitly.
 *
 * The predicate mirrors the pass's owner rule exactly: a bound
 * `r2-module-qualified-call-resolved-through-its-own-module` row whose target symbol's owner module
 * is NOT the module the row names. Those 10 are:
 *
 *   5 × `Plug.StaticTest.FilterPlug.call/2`        -> outer `Plug.StaticTest.call/2` (line 13)
 *   3 × `Plug.StaticTest.RaiseOnMissingOnlyPlug.call/2` -> outer `Plug.StaticTest.call/2`
 *   2 × `Plug.DebuggerTest.StyledRouter.call/2`    -> `Plug.DebuggerTest.Router.call/2` (line 32)
 *
 * `use Plug.Builder` GENERATES `call/2`; the inner modules declare no `call` symbol, so the right
 * outcome is a refusal, not a guess at the outer `call`. The repair writes the named policy
 * `withdrawn-elixir-qualified-call-owner-mismatch` (a `withdrawn-` family policy, NOT in the
 * pass's eligibility predicate because the pass only sees `target_symbol_id IS NULL AND policy IS
 * NULL`), a `reasonCode`, and records the target it withdrew. It does NOT write `bindingPolicy` on
 * any GAP row other than the withdrawn rows themselves.
 *
 * ## Usage
 *
 *   npx tsx script/m14/elixir-qualified-call-mismatch-repair.ts <db>                    # dry-run (read-only)
 *   npx tsx script/m14/elixir-qualified-call-mismatch-repair.ts <db> --apply            # write
 *   npx tsx script/m14/elixir-qualified-call-mismatch-repair.ts <db> --project <pid>
 *
 * Default is DRY-RUN and opens the store read-only. `--apply` wraps the updates in one transaction
 * and is idempotent: after it runs, the predicate matches zero rows.
 */
import Database from "better-sqlite3"

export const ELIXIR_MISMATCH_POLICY = "withdrawn-elixir-qualified-call-owner-mismatch"
export const ELIXIR_MISMATCH_REASON =
  "the-module-qualified-row-names-a-nested-module-whose-declaration-was-bound-to-a-leaf-owned-by-an-outer-module-wrong-module"
export const ELIXIR_MISMATCH_BASIS = "r2-module-qualified-call-resolved-through-its-own-module"

export interface MismatchRow {
  id: string
  targetExternal: string
  targetSymbolId: string
  targetName: string
  targetOwner: string | null
  sourcePath: string
  lineNumber: number | null
}

export interface MismatchCensus {
  scanned: number
  mismatched: number
  rows: MismatchRow[]
}

/**
 * A row's named module is the dotted part of `Module.fun/arity`; the leaf's owner module must be
 * EXACTLY that module (a nested module is a different module from its outer one).
 */
export function namedModuleOf(targetExternal: string): { mod: string; leaf: string; arity: number | null } | null {
  const raw = String(targetExternal ?? "")
  const base = raw.includes("/") ? raw.slice(0, raw.lastIndexOf("/")) : raw
  const dot = base.lastIndexOf(".")
  if (dot <= 0) return null
  const mod = base.slice(0, dot)
  const leaf = base.slice(dot + 1)
  if (!mod || !leaf) return null
  const arText = raw.includes("/") ? raw.slice(raw.lastIndexOf("/") + 1) : ""
  const arity = /^\d+$/.test(arText) ? Number(arText) : null
  return { mod, leaf, arity }
}

export function classifyMismatches(rawDb: any, projectId: string): MismatchCensus {
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS te, r.target_symbol_id AS tid, r.line_number AS ln,
              sf.relative_path AS sp,
              ts.name AS tname, o.name AS ownerName
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         LEFT JOIN brain_symbol o ON o.id = ts.owner_symbol_id
        WHERE r.project_id = ?
          AND lower(COALESCE(sf.language, '')) = 'elixir'
          AND r.target_symbol_id IS NOT NULL
          AND json_extract(COALESCE(r.metadata, '{}'), '$.bindingBasis') = ?`,
    )
    .all(projectId, ELIXIR_MISMATCH_BASIS) as Array<{
    id: string
    te: string
    tid: string
    ln: number | null
    sp: string
    tname: string
    ownerName: string | null
  }>

  const out: MismatchCensus = { scanned: rows.length, mismatched: 0, rows: [] }
  for (const r of rows) {
    const named = namedModuleOf(String(r.te ?? ""))
    if (!named) continue
    if (r.ownerName != null && String(r.ownerName) === named.mod) continue
    out.mismatched++
    out.rows.push({
      id: r.id,
      targetExternal: String(r.te),
      targetSymbolId: r.tid,
      targetName: r.tname,
      targetOwner: r.ownerName,
      sourcePath: r.sp,
      lineNumber: r.ln,
    })
  }
  return out
}

export function applyMismatchRepair(
  rawDb: any,
  projectId: string,
  now = Date.now(),
): MismatchCensus & { applied: number } {
  const census = classifyMismatches(rawDb, projectId)
  const update = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL,
            is_cross_file = 0,
            is_cross_language = 0,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), '$.bindingBasis', '$.reboundReason'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.withdrawnFromBasis', ?,
              '$.withdrawnTarget', ?,
              '$.withdrawnAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  let applied = 0
  const tx = rawDb.transaction(() => {
    for (const row of census.rows) {
      const n = Number(
        update.run(
          ELIXIR_MISMATCH_POLICY,
          ELIXIR_MISMATCH_REASON,
          ELIXIR_MISMATCH_BASIS,
          row.targetSymbolId,
          now,
          row.id,
          projectId,
        )?.changes ?? 0,
      )
      applied += n
    }
  })
  tx()
  return { ...census, applied }
}

function main(): void {
  const args = process.argv.slice(2)
  const apply = args.includes("--apply")
  const dbPath = args.find((a) => !a.startsWith("--"))
  if (!dbPath) {
    console.error("usage: elixir-qualified-call-mismatch-repair.ts <db> [--project <pid>] [--apply]")
    process.exit(2)
  }
  const db = new Database(dbPath, apply ? {} : { readonly: true })
  db.pragma("busy_timeout = 30000")
  const projArgIdx = args.indexOf("--project")
  const pidArg = projArgIdx >= 0 ? args[projArgIdx + 1] : undefined
  const pid = pidArg ?? (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id

  const census = classifyMismatches(db, pid)
  console.log(`ELIXIR — QUALIFIED-CALL MODULE-OWNER MISMATCH REPAIR`)
  console.log(`store: ${dbPath}`)
  console.log(`project: ${pid}`)
  console.log(`basis rows: ${census.scanned} · mismatched: ${census.mismatched}`)
  for (const r of census.rows) {
    console.log(`  ${r.targetExternal}  ->  ${r.targetName} (owner ${r.targetOwner ?? "null"}) @${r.sourcePath}:${r.lineNumber}`)
  }
  if (!apply) {
    console.log("DRY-RUN — nothing written. Re-run with --apply to un-bind these rows.")
    db.close()
    return
  }
  const result = applyMismatchRepair(db, pid)
  const after = classifyMismatches(db, pid)
  const policyCount = Number(
    (db.prepare(
      `SELECT COUNT(*) n FROM brain_relationship WHERE project_id=? AND json_extract(COALESCE(metadata,'{}'),'$.bindingPolicy')=?`,
    ).get(pid, ELIXIR_MISMATCH_POLICY) as any).n,
  )
  console.log(`APPLIED: ${result.applied} rows un-bound with policy '${ELIXIR_MISMATCH_POLICY}'`)
  console.log(`  after: mismatched=${after.mismatched} (expected 0) · rows carrying policy=${policyCount}`)
  if (result.applied !== census.mismatched || after.mismatched !== 0 || policyCount !== census.mismatched) {
    console.log(`RESULT: FAIL — applied=${result.applied} expected=${census.mismatched} residual=${after.mismatched}`)
    db.close()
    process.exit(1)
  }
  const second = classifyMismatches(db, pid)
  console.log(`  IDEMPOTENT: re-classify mismatched=${second.mismatched} (expected 0)`)
  console.log("RESULT: PASS")
  db.close()
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main()
}
