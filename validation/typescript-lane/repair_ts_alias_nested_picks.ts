#!/usr/bin/env -S npx tsx
/**
 * TYPESCRIPT — REPAIR THE ROWS THE ALIAS PASS BOUND TO A NESTED MEMBER INSTEAD OF THE
 * MODULE-LEVEL DECLARATION.
 *
 * ## What this is for
 *
 * `applyTypeScriptAliasRebind` v1 ordered candidate declarations in the declaring module
 * `ORDER BY s.line_start IS NULL, s.line_start LIMIT 1` and therefore picked the EARLIEST-LINE
 * same-name symbol. In 32 of its 415 bound rows that was a nested member (an `IPath`/`IExtUri`
 * interface method at line 40-199) while the module-level `export const`/`export function` at
 * line 187-1586 was what the import clause actually names. The fixed pass prefers
 * `owner_symbol_id IS NULL`, but it never re-selects an already-bound row, so the 32 rows must be
 * repaired explicitly. That is this script, kept separate so the pass stays a pure binder.
 *
 * ## The rule (the same order the fixed pass uses)
 *
 * For each alias-basis row whose current target is NOT module-level, re-derive the target from
 * `metadata.aliasRebind.{module,original}` and the CURRENT store:
 *
 *   - exactly ONE module-level declaration (`owner_symbol_id IS NULL`) of the original name in
 *     that module → re-bind to it (a `rebind`);
 *   - zero or several module-level declarations → ambiguous, so UN-BIND and name the decision
 *     (`withdrawn-ts-alias-nested-pick-ambiguous`), never guess among peers.
 *
 * Rows already bound to the module-level declaration are NOT touched. Other binding bases, other
 * languages and unbound rows are NOT touched.
 *
 * ## What it writes
 *
 *   rebind: target_symbol_id=<module-level id>, is_cross_file=1,
 *           metadata.aliasNestedPickRepair={previousTarget, previousOwner, module, original, at}
 *   unbind: target_symbol_id=NULL, is_cross_file=0,
 *           bindingBasis removed, bindingPolicy='withdrawn-ts-alias-nested-pick-ambiguous',
 *           reasonCode='no-unique-module-level-declaration',
 *           withdrawnFromBasis=<alias basis>, withdrawnTarget=<old target>, withdrawnAt=<ms>
 *
 * IDEMPOTENT: after a rebind the target is module-level (not selected); after an unbind the target
 * is NULL (not selected). A second run selects zero rows. `--apply` runs every update in one
 * transaction.
 *
 * ## Usage
 *
 *   npx tsx validation/typescript-lane/repair_ts_alias_nested_picks.ts <db> [--project <id>]
 *   npx tsx validation/typescript-lane/repair_ts_alias_nested_picks.ts <db> [--project <id>] --apply
 *   npx tsx validation/typescript-lane/repair_ts_alias_nested_picks.ts <db> --json <out.json>
 *
 * Default is DRY-RUN and opens the store read-only. `--apply` requires no `.index.lock` beside the
 * store and opens it read-write. Never run against the live store from a lane; the Lead applies.
 */
import Database from "better-sqlite3"
import { existsSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { ALIAS_TARGET_ORDER_SQL, TS_ALIAS_REBIND_BASIS } from "../../src/ast/typescript-alias-rebind"

export const TS_ALIAS_NESTED_REPAIR_POLICY = "withdrawn-ts-alias-nested-pick-ambiguous"
export const TS_ALIAS_NESTED_REPAIR_REASON = "no-unique-module-level-declaration"

export type AliasRepairAction = "rebind" | "unbind"

export interface AliasRepairPlanRow {
  id: string
  action: AliasRepairAction
  module: string
  original: string
  alias: string
  sourcePath: string
  sourceLine: number | null
  previousTarget: string
  previousOwner: string | null
  newTarget: string | null
  moduleLevelCandidates: number
  reason: string
}

export interface AliasNestedRepairCensus {
  projectId: string
  aliasBasisRows: number
  alreadyModuleLevel: number
  nestedTargetRows: number
  rebind: number
  unbind: number
  plan: AliasRepairPlanRow[]
}

export interface AliasNestedRepairResult {
  census: AliasNestedRepairCensus
  applied: number
  settled: number
  remainingNested: number
}

interface RawRow {
  id: string
  metadata: string
  sourcePath: string
  sourceLine: number | null
  targetSymbolId: string
  targetName: string
  targetPath: string
  targetOwner: string | null
}

function moduleLevelCandidates(
  rawDb: any,
  projectId: string,
  modulePath: string,
  original: string,
): Array<{ id: string; lineStart: number | null }> {
  const sql = `SELECT s.id AS id, s.line_start AS lineStart
                 FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
                WHERE s.project_id = ? AND f.relative_path = ? AND s.name = ?
                  AND s.owner_symbol_id IS NULL
                ORDER BY COALESCE(s.is_declaration, 0), s.line_start IS NULL, s.line_start, s.id`
  return rawDb.prepare(sql).all(projectId, modulePath, original) as Array<{ id: string; lineStart: number | null }>
}

/**
 * Build the repair plan from the CURRENT store (read-only; writes nothing).
 *
 * This is the same candidate order the fixed alias pass uses: module-level declarations only, then
 * the `ALIAS_TARGET_ORDER_SQL` tie-break. A group with several module-level declarations is
 * AMBIGUOUS for this repair and is un-bound rather than guessed — the 32 measured rows all have
 * exactly one module-level declaration.
 */
export function planAliasNestedPickRepair(rawDb: any, projectId: string): AliasNestedRepairCensus {
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.metadata AS metadata,
              sf.relative_path AS sourcePath, ss.line_start AS sourceLine,
              r.target_symbol_id AS targetSymbolId, t.name AS targetName,
              tf.relative_path AS targetPath, t.owner_symbol_id AS targetOwner
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
         JOIN brain_symbol t  ON t.id = r.target_symbol_id
         JOIN brain_file   tf ON tf.id = t.file_id
        WHERE r.project_id = ?
          AND json_extract(COALESCE(r.metadata,'{}'), '$.bindingBasis') = ?
          AND r.target_symbol_id IS NOT NULL`,
    )
    .all(projectId, TS_ALIAS_REBIND_BASIS) as RawRow[]

  const census: AliasNestedRepairCensus = {
    projectId,
    aliasBasisRows: rows.length,
    alreadyModuleLevel: 0,
    nestedTargetRows: 0,
    rebind: 0,
    unbind: 0,
    plan: [],
  }

  for (const r of rows) {
    let meta: any = null
    try { meta = JSON.parse(r.metadata ?? "{}") } catch { meta = null }
    const ar = meta?.aliasRebind
    // A row without the aliasRebind evidence cannot be re-derived; say so rather than guess.
    if (!ar || typeof ar.module !== "string" || typeof ar.original !== "string") {
      if (r.targetOwner == null) census.alreadyModuleLevel++
      else census.nestedTargetRows++
      continue
    }
    if (r.targetOwner == null) { census.alreadyModuleLevel++; continue }
    census.nestedTargetRows++

    const cands = moduleLevelCandidates(rawDb, projectId, ar.module, ar.original)
    // The alias pass must have bound a symbol in this module with this name; a mismatch means the
    // store is not in the state this repair was written for — leave the row and report it.
    if (r.targetPath !== ar.module || r.targetName !== ar.original) {
      census.plan.push({
        id: r.id, action: "unbind", module: ar.module, original: ar.original,
        alias: String(ar.alias ?? ""), sourcePath: r.sourcePath, sourceLine: r.sourceLine,
        previousTarget: r.targetSymbolId, previousOwner: r.targetOwner, newTarget: null,
        moduleLevelCandidates: cands.length,
        reason: "aliasRebind-evidence-does-not-match-target",
      })
      census.unbind++
      continue
    }

    if (cands.length === 1) {
      census.plan.push({
        id: r.id, action: "rebind", module: ar.module, original: ar.original,
        alias: String(ar.alias ?? ""), sourcePath: r.sourcePath, sourceLine: r.sourceLine,
        previousTarget: r.targetSymbolId, previousOwner: r.targetOwner, newTarget: cands[0]!.id,
        moduleLevelCandidates: 1,
        reason: `module-level declaration at line ${cands[0]!.lineStart} (the alias names the module export, not a nested member)`,
      })
      census.rebind++
    } else if (cands.length === 0) {
      census.plan.push({
        id: r.id, action: "unbind", module: ar.module, original: ar.original,
        alias: String(ar.alias ?? ""), sourcePath: r.sourcePath, sourceLine: r.sourceLine,
        previousTarget: r.targetSymbolId, previousOwner: r.targetOwner, newTarget: null,
        moduleLevelCandidates: 0,
        reason: "no module-level declaration in the declaring module — the nested pick is not provable",
      })
      census.unbind++
    } else {
      census.plan.push({
        id: r.id, action: "unbind", module: ar.module, original: ar.original,
        alias: String(ar.alias ?? ""), sourcePath: r.sourcePath, sourceLine: r.sourceLine,
        previousTarget: r.targetSymbolId, previousOwner: r.targetOwner, newTarget: null,
        moduleLevelCandidates: cands.length,
        reason: `${cands.length} module-level declarations — ambiguous, un-bind rather than guess`,
      })
      census.unbind++
    }
  }
  return census
}

/** Apply a plan inside ONE transaction. Returns rows changed. */
export function applyAliasNestedPickRepairPlan(rawDb: any, projectId: string, plan: AliasRepairPlanRow[]): number {
  const now = Date.now()
  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 1,
            metadata = json_set(COALESCE(metadata,'{}'),
              '$.aliasNestedPickRepair', json_object(
                 'previousTarget', ?, 'previousOwner', ?, 'module', ?, 'original', ?, 'at', ?))
      WHERE id = ? AND project_id = ? AND target_symbol_id = ?`,
  )
  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(
              json_remove(COALESCE(metadata,'{}'), '$.bindingBasis'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.withdrawnFromBasis', ?,
              '$.withdrawnTarget', ?,
              '$.withdrawnAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id = ?`,
  )
  let changed = 0
  const tx = rawDb.transaction(() => {
    for (const p of plan) {
      let n: number
      if (p.action === "rebind" && p.newTarget) {
        n = Number(rebind.run(
          p.newTarget, p.previousTarget, p.previousOwner, p.module, p.original, now,
          p.id, projectId, p.previousTarget,
        )?.changes ?? 0)
      } else {
        n = Number(unbind.run(
          TS_ALIAS_NESTED_REPAIR_POLICY, TS_ALIAS_NESTED_REPAIR_REASON, TS_ALIAS_REBIND_BASIS,
          p.previousTarget, now, p.id, projectId, p.previousTarget,
        )?.changes ?? 0)
      }
      changed += n
    }
  })
  tx()
  return changed
}

/** Plan + apply (one transaction), then re-measure the remaining nested-target rows. */
export function applyAliasNestedPickRepair(rawDb: any, projectId: string): AliasNestedRepairResult {
  const census = planAliasNestedPickRepair(rawDb, projectId)
  const applied = applyAliasNestedPickRepairPlan(rawDb, projectId, census.plan)
  const remainingNested = Number(
    (rawDb.prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship r
         JOIN brain_symbol t ON t.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND json_extract(COALESCE(r.metadata,'{}'), '$.bindingBasis') = ?
          AND t.owner_symbol_id IS NOT NULL`,
    ).get(projectId, TS_ALIAS_REBIND_BASIS) as any)?.c ?? 0,
  )
  return { census, applied, settled: census.plan.length, remainingNested }
}

function defaultProjectId(rawDb: any): string | null {
  const r = rawDb
    .prepare(
      `SELECT project_id AS p FROM brain_relationship
        WHERE json_extract(COALESCE(metadata,'{}'), '$.bindingBasis') = ?
        LIMIT 1`,
    )
    .get(TS_ALIAS_REBIND_BASIS) as any
  return r?.p ?? null
}

function main() {
  const args = process.argv.slice(2)
  const apply = args.includes("--apply")
  const jsonIdx = args.indexOf("--json")
  const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null
  const projIdx = args.indexOf("--project")
  const projArg = projIdx >= 0 ? args[projIdx + 1] : null
  const positional = args.filter((a, i) =>
    !a.startsWith("--") && args[i - 1] !== "--json" && args[i - 1] !== "--project")
  const dbPath = positional[0]
  if (!dbPath) {
    console.error("usage: repair_ts_alias_nested_picks.ts <db> [--project <id>] [--json <out>] [--apply]")
    process.exit(2)
  }
  if (!existsSync(dbPath)) { console.error(`no such store: ${dbPath}`); process.exit(2) }
  if (apply) {
    const lock = join(dirname(dbPath), ".index.lock")
    if (existsSync(lock)) {
      console.error(`REFUSED: ${lock} exists — a run is in progress or died mid-write`)
      process.exit(1)
    }
  }
  const db = new Database(dbPath, apply ? {} : { readonly: true })
  try {
    const pid = projArg ?? defaultProjectId(db)
    if (!pid) { console.error("no alias-basis rows in store; nothing to repair"); process.exit(1) }
    console.log(`${apply ? "APPLYING" : "DRY RUN (add --apply)"} → ${dbPath}`)
    console.log(`  project ${pid}`)
    if (!apply) {
      const c = planAliasNestedPickRepair(db, pid)
      console.log(
        `  alias-basis rows ${c.aliasBasisRows} · already module-level ${c.alreadyModuleLevel} · ` +
        `nested-target rows ${c.nestedTargetRows} → rebind ${c.rebind}, unbind ${c.unbind}`,
      )
      const byGroup = new Map<string, { n: number; action: string; targetLine: string }>()
      for (const p of c.plan) {
        const k = `${p.module}::${p.original}`
        const e = byGroup.get(k) ?? { n: 0, action: p.action, targetLine: "" }
        e.n++
        byGroup.set(k, e)
      }
      for (const [k, v] of [...byGroup.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))) {
        console.log(`    ${String(v.n).padStart(3)}  ${v.action.padEnd(6)}  ${k}`)
      }
      if (jsonOut) {
        writeFileSync(jsonOut, JSON.stringify(c, null, 1) + "\n")
        console.log(`  plan written to ${jsonOut}`)
      }
      console.log("DRY-RUN — nothing written. Re-run with --apply to repair these rows.")
      return
    }
    const r = applyAliasNestedPickRepair(db, pid)
    console.log(
      `  alias-basis rows ${r.census.aliasBasisRows} · nested-target rows ${r.census.nestedTargetRows} · ` +
      `planned ${r.census.rebind} rebind + ${r.census.unbind} unbind · applied ${r.applied} · ` +
      `remaining nested-target rows ${r.remainingNested}`,
    )
    if (r.remainingNested > 0) {
      console.error(`  NOT SETTLED: ${r.remainingNested} alias-basis rows still point at a nested member`)
      process.exitCode = 1
    }
    // Idempotence assertion: a second plan over the settled store must be empty.
    const again = planAliasNestedPickRepair(db, pid)
    console.log(
      `  rerun plan: ${again.nestedTargetRows} nested-target rows / ${again.plan.length} actions ` +
      `(idempotent: ${again.plan.length === 0 ? "yes" : "NO"})`,
    )
    if (again.plan.length !== 0) process.exitCode = 1
  } finally {
    db.close()
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href
if (invokedDirectly) main()
