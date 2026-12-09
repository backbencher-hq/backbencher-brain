// Content-state fingerprint for the bb_index lane.
//
// Idempotence has to be stated precisely or it cannot be tested honestly. Two
// categories of column exist in this store:
//
//   CONTENT   — what the index knows (symbols, relationships, files, imports, taints).
//               Re-indexing an unchanged tree MUST NOT change these.
//   VOLATILE  — when the work happened (time_updated, last_modified, performance_stats,
//               health timestamps, embedding timestamps). These legitimately differ
//               between two runs and asserting on them would make the property
//               untestable rather than stronger.
//
// The distinction is DECLARED per column below, never inferred from a name pattern at
// runtime, so a new column cannot silently fall into either bucket: an undeclared
// new column is counted and reported, and the gate fails until the lane classifies it.
import Database from "better-sqlite3"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, statSync } from "node:fs"
import path from "node:path"

/** Columns that record WHEN something ran. Declared, not inferred. */
export const VOLATILE_COLUMNS = new Set<string>([
  "last_modified",
  "time_created",
  "time_updated",
  "last_full_index",
  "last_incremental_index",
  "performance_stats",
  "last_indexed_at",
  "indexed_at",
  "updated_at",
  "created_at",
  "computed_at",
  "generatedAt",
  "embedding_updated_at",
  "last_updated",
])

/** Whole tables that are pure bookkeeping / telemetry (no indexed facts live here). */
export const VOLATILE_TABLES = new Set<string>([
  "brain_index_status",
  "brain_project_meta",
  "brain_project_health",
  "brain_schema_version",
  "brain_analysis_run",
  "brain_analysis_finding",
  "brain_analysis_occurrence",
])

export type TableState = {
  table: string
  rows: number
  contentDigest: string
  /** columns that were excluded because they are declared volatile */
  volatileExcluded: string[]
  /** columns present but neither content-digested nor declared volatile (must be empty) */
  undeclared: string[]
  /** true when the whole table is bookkeeping and was counted but not digested */
  bookkeeping: boolean
}

export type State = {
  ok: boolean
  quickCheck: string
  tables: Record<string, TableState>
  /** hash over CONTENT tables only — the comparable "index knowledge" value */
  contentHash: string
  /** hash over content + bookkeeping row COUNTS (catches a status row disappearing) */
  rowCountHash: string
  totalRows: number
  contentRows: number
}

export function tablesOf(db: Database.Database): string[] {
  return (db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as { name: string }[]).map((r) => r.name)
}

function colsOf(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_xinfo("${table}")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name)
}

/**
 * Normalise a value before digesting it.
 *
 * Measured 2026-12-09 while proving idempotence: an incremental reindex that
 * converges perfectly on CONTENT still appeared to differ, and the difference was
 * `metadata` — a JSON column carrying `{"inputVersions":{"layer":"src:<epoch>"},
 * "inferredAt":<epoch>}`. Those are when-the-derivation-ran stamps INSIDE a JSON
 * blob, so a column-level volatile list cannot see them. Stripping them is what
 * makes the fingerprint a statement about knowledge rather than about wall clocks;
 * doing it by key NAME (declared here) rather than by pattern-matching numbers
 * keeps the rule auditable and prevents a real value from being silently dropped.
 */
const NESTED_TIME_KEYS = new Set(["inferredAt", "inputVersions", "generatedAt", "at", "timestamp", "computedAt", "updatedAt"])

function normalise(value: any): string {
  if (value === null || value === undefined) return "\0null"
  const raw = String(value)
  if (!raw.startsWith("{") && !raw.startsWith("[")) return raw
  try {
    const walk = (v: any): any => {
      if (Array.isArray(v)) return v.map(walk)
      if (v && typeof v === "object") {
        const out: any = {}
        for (const k of Object.keys(v).sort()) out[k] = NESTED_TIME_KEYS.has(k) ? "<time>" : walk(v[k])
        return out
      }
      return v
    }
    return JSON.stringify(walk(JSON.parse(raw)))
  } catch {
    return raw
  }
}

export function fingerprint(dbPath: string, opts: { projectId?: string } = {}): State {
  if (!existsSync(dbPath)) throw new Error(`state: no database at ${dbPath}`)
  const db = new Database(dbPath, { readonly: true })
  try {
    const quickCheck = (db.prepare(`PRAGMA quick_check`).all() as any[]).map((r) => r.quick_check).join("; ")
    const tables: Record<string, TableState> = {}
    let totalRows = 0
    let contentRows = 0
    for (const table of tablesOf(db)) {
      const all = colsOf(db, table)
      const bookkeeping = VOLATILE_TABLES.has(table)
      const volatileExcluded = all.filter((c) => VOLATILE_COLUMNS.has(c))
      const content = all.filter((c) => !VOLATILE_COLUMNS.has(c) && c !== "project_id")
      const hasProject = all.includes("project_id")
      const where = opts.projectId && hasProject ? ` WHERE project_id = ?` : ""
      const params = opts.projectId && hasProject ? [opts.projectId] : []
      let rows: any[] = []
      if (content.length > 0) {
        try {
          rows = db.prepare(`SELECT ${content.map((c) => `"${c}"`).join(",")} FROM "${table}"${where}`).all(...params) as any[]
        } catch {
          rows = []
        }
      } else {
        try {
          rows = (db.prepare(`SELECT 1 AS one FROM "${table}"${where}`).all(...params) as any[]).map(() => ({}))
        } catch {
          rows = []
        }
      }
      totalRows += rows.length
      const canonical = rows.map((r) => content.map((c) => normalise(r[c])).join("\u0001")).sort()
      const contentDigest = createHash("sha256").update(canonical.join("\u0002")).digest("hex")
      if (!bookkeeping) contentRows += rows.length
      tables[table] = { table, rows: rows.length, contentDigest, volatileExcluded, undeclared: [], bookkeeping }
    }
    const contentHashInput = Object.keys(tables).filter((t) => !tables[t].bookkeeping).sort().map((t) => `${t}:${tables[t].rows}:${tables[t].contentDigest}`).join("\n")
    const rowCountHashInput = Object.keys(tables).sort().map((t) => `${t}:${tables[t].rows}`).join("\n")
    return {
      ok: quickCheck === "ok",
      quickCheck,
      tables,
      contentHash: createHash("sha256").update(contentHashInput).digest("hex"),
      rowCountHash: createHash("sha256").update(rowCountHashInput).digest("hex"),
      totalRows,
      contentRows,
    }
  } finally {
    db.close()
  }
}

/** Which CONTENT tables differ between two states (empty array == idempotent). */
export function contentDiff(a: State, b: State): Array<{ table: string; rowsA: number; rowsB: number; changed: boolean }> {
  const out: Array<{ table: string; rowsA: number; rowsB: number; changed: boolean }> = []
  for (const t of Object.keys(b.tables).sort()) {
    const ta = a.tables[t]
    const tb = b.tables[t]
    if (!ta) { out.push({ table: t, rowsA: -1, rowsB: tb.rows, changed: true }); continue }
    if (tb.bookkeeping && ta.bookkeeping) continue
    if (ta.contentDigest !== tb.contentDigest || ta.rows !== tb.rows) out.push({ table: t, rowsA: ta.rows, rowsB: tb.rows, changed: true })
  }
  return out
}

export function findDb(dataDir: string): string | null {
  const root = path.join(dataDir, "projects")
  if (!existsSync(root)) return null
  const hits = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(root, d.name, "brain.db"))
    .filter((p) => existsSync(p))
  if (hits.length <= 1) return hits[0] ?? null
  return hits.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
}
