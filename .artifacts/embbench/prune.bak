/**
 * SC-11 — removing columns that a legacy store still carries.
 *
 * `indexed_at` (brain_file) and `is_dynamic` (brain_import) were declared with no
 * writer and no reader, and were REMOVED from the DDL. `ensureSchema` runs
 * `CREATE TABLE IF NOT EXISTS`, so a store created before the removal keeps the
 * dead columns forever: the DDL is clean, the store is not.
 *
 * `ALTER TABLE ... DROP COLUMN` was declined when the columns were removed, for
 * three sound reasons that this module now answers rather than ignores:
 *
 *   1. **It needs SQLite >= 3.35.** `supportsDropColumn()` checks the RUNNING
 *      library instead of assuming, so an older build gets a named refusal
 *      rather than a crash.
 *   2. **It fails when an index, trigger or view names the column.** `blockers()`
 *      enumerates those from `sqlite_master` and refuses with the object named,
 *      so the failure is legible instead of a raw "error in index ...".
 *   3. **It would otherwise run on every `bb` open.** It does not: this is only
 *      reachable from an explicit maintenance call. Nothing here is invoked by
 *      ensureSchema or by `bb index`.
 *
 * The operation is destructive, so it is opt-in, dry-runnable and verifies
 * afterwards that the column is gone.
 */

export interface PruneTarget {
  table: string
  column: string
  /** The commit that removed it from the DDL, for the audit trail. */
  removedIn: string
}

export const PRUNABLE_COLUMNS: PruneTarget[] = [
  { table: "brain_file", column: "indexed_at", removedIn: "dd099b2d7" },
  { table: "brain_import", column: "is_dynamic", removedIn: "dd099b2d7" },
]

export interface PruneFinding {
  table: string
  column: string
  present: boolean
  removed: boolean
  /** Rows holding a non-NULL value — proves the column is dead, not merely unused. */
  nonNullRows: number
  /** Why it cannot be pruned, when it cannot. */
  refusal: string | null
}

/** SQLite >= 3.35 has DROP COLUMN. Checked against the RUNNING library. */
export function supportsDropColumn(version: string): boolean {
  const m = version.match(/(\d+)\.(\d+)\.(\d+)/)
  if (!m) return false
  const [major, minor] = [Number(m[1]), Number(m[2])]
  return major > 3 || (major === 3 && minor >= 35)
}

/** Indexes, triggers and views whose definition names the column — each blocks DROP COLUMN. */
function blockers(rawDb: any, table: string, column: string): string[] {
  const out: string[] = []
  try {
    const objs = rawDb
      .prepare(`SELECT name, type, sql FROM sqlite_master WHERE type IN ('index','trigger','view') AND sql IS NOT NULL`)
      .all() as Array<{ name: string; type: string; sql: string }>
    const re = new RegExp(`\\b${column}\\b`)
    for (const o of objs) if (re.test(o.sql)) out.push(`${o.type} ${o.name}`)
  } catch {
    /* sqlite_master is always readable; a failure here is not worth failing the run over */
  }
  return out
}

function columnExists(rawDb: any, table: string, column: string): boolean {
  try {
    const cols = rawDb.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
    return cols.some((c) => c.name === column)
  } catch {
    return false
  }
}

/**
 * Plan (and optionally apply) the removal of the dead columns.
 *
 * `apply` is the explicit consent. With `apply: false` this only reports what it
 * WOULD do, so the default path cannot mutate a store.
 */
export function pruneDeadColumns(
  rawDb: any,
  opts: { apply: boolean } = { apply: false },
): { sqliteVersion: string; supported: boolean; findings: PruneFinding[]; applied: number } {
  const sqliteVersion = String(rawDb.prepare("SELECT sqlite_version() AS v").get()?.v ?? "")
  const supported = supportsDropColumn(sqliteVersion)
  const findings: PruneFinding[] = []
  let applied = 0

  for (const t of PRUNABLE_COLUMNS) {
    const present = columnExists(rawDb, t.table, t.column)
    if (!present) {
      findings.push({ table: t.table, column: t.column, present: false, removed: false, nonNullRows: 0, refusal: null })
      continue
    }
    let nonNullRows = 0
    try {
      nonNullRows = Number(
        rawDb.prepare(`SELECT COUNT(*) AS c FROM ${t.table} WHERE ${t.column} IS NOT NULL`).get()?.c ?? 0,
      )
    } catch {
      /* fall through with 0 */
    }
    if (!supported) {
      findings.push({
        table: t.table,
        column: t.column,
        present: true,
        removed: false,
        nonNullRows,
        refusal: `SQLite ${sqliteVersion} predates DROP COLUMN (needs >= 3.35)`,
      })
      continue
    }
    const blocked = blockers(rawDb, t.table, t.column)
    if (blocked.length > 0) {
      findings.push({
        table: t.table,
        column: t.column,
        present: true,
        removed: false,
        nonNullRows,
        refusal: `named by ${blocked.join(", ")}`,
      })
      continue
    }
    if (!opts.apply) {
      findings.push({ table: t.table, column: t.column, present: true, removed: false, nonNullRows, refusal: null })
      continue
    }
    try {
      rawDb.exec(`ALTER TABLE ${t.table} DROP COLUMN ${t.column}`)
      const gone = !columnExists(rawDb, t.table, t.column)
      if (gone) applied++
      findings.push({
        table: t.table,
        column: t.column,
        present: true,
        removed: gone,
        nonNullRows,
        refusal: gone ? null : "the statement ran but the column is still present",
      })
    } catch (e: any) {
      findings.push({
        table: t.table,
        column: t.column,
        present: true,
        removed: false,
        nonNullRows,
        refusal: String(e?.message ?? e),
      })
    }
  }
  return { sqliteVersion, supported, findings, applied }
}
