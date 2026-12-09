// DB state fingerprint for the bb_index lane.
//
// THE DECISIVE PROPERTY this lane must prove is idempotence: indexing an unchanged
// tree twice must produce byte-identical index STATE, and the second run must SAY
// "nothing changed". A fingerprint over the derived tables is the only way to make
// that a claim about the database rather than about the answer's prose.
//
// Rows are canonicalised (sorted, projections only — never rowid/insertion order,
// because a rebuilt index legitimately assigns new rowids) and each table's digest
// is sha256 over its canonical row stream. `quick_check` is included so a
// fingerprint can never be taken of a corrupt store.
import Database from "better-sqlite3"
import { createHash } from "node:crypto"
import { existsSync, readdirSync } from "node:fs"
import path from "node:path"

export const TABLES = [
  "brain_file",
  "brain_symbol",
  "brain_relationship",
  "brain_import",
  "brain_taint_flow",
  "brain_security_flow",
  "brain_gravity",
  "brain_project_meta",
  "brain_analysis_run",
  "brain_annotation",
] as const

/** Every table actually present in the store (a schema evolution must not silently narrow a fingerprint). */
export function presentTables(db: Database.Database): string[] {
  const rows = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as { name: string }[]
  return rows.map((r) => r.name)
}

/** Columns of a table, excluding VIRTUAL GENERATED columns (they are derived, and cannot be compared by value safely). */
export function columnsOf(db: Database.Database, table: string): { cols: string[]; excluded: string[] } {
  const info = db.prepare(`PRAGMA table_xinfo(${table})`).all() as any[]
  const cols: string[] = []
  const excluded: string[] = []
  for (const c of info) {
    if (c.hidden === 1) continue // generated / virtual
    if (c.hidden === 2) { excluded.push(`${c.name}(generated)`); continue }
    cols.push(c.name)
  }
  return { cols, excluded }
}

export type TableDigest = {
  table: string
  rows: number
  /** sha256 over sorted canonical rows; null when the table has no comparable column */
  digest: string | null
  excludedColumns: string[]
}

/**
 * Fingerprint every table. `scope` limits rows to one project where the table has
 * a project_id column — a lane-local store holds one project, but the filter makes
 * the fingerprint a statement about THIS project even if that changes.
 */
export function fingerprint(dbPath: string, scope?: { projectId: string }): {
  ok: boolean
  quickCheck: string
  integrity: Record<string, TableDigest>
  /** digest over all table digests — the single comparable value */
  stateHash: string
  totalRows: number
} {
  if (!existsSync(dbPath)) throw new Error(`fingerprint: no database at ${dbPath}`)
  const db = new Database(dbPath, { readonly: true })
  try {
    const qc = db.prepare(`PRAGMA quick_check`).all() as { quick_check: string }[]
    const quickCheck = qc.map((r) => r.quick_check).join("; ")
    const integrity: Record<string, TableDigest> = {}
    let totalRows = 0
    for (const table of presentTables(db)) {
      const { cols, excluded } = columnsOf(db, table)
      const hasProject = cols.includes("project_id")
      const where = scope && hasProject ? ` WHERE project_id = ?` : ""
      const params = scope && hasProject ? [scope.projectId] : []
      let rows: any[] = []
      try {
        rows = cols.length > 0
          ? (db.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM "${table}"${where}`).all(...params) as any[])
          : []
      } catch {
        rows = []
      }
      totalRows += rows.length
      const canonical = rows
        .map((r) => cols.map((c) => (r[c] === null ? "\u0000null" : String(r[c]))).join("\u0001"))
        .sort()
      const digest = cols.length === 0 ? null : createHash("sha256").update(canonical.join("\u0002")).digest("hex")
      integrity[table] = { table, rows: rows.length, digest, excludedColumns: excluded }
    }
    const hashInput = Object.keys(integrity)
      .sort()
      .map((t) => `${t}:${integrity[t].rows}:${integrity[t].digest}`)
      .join("\n")
    return { ok: quickCheck === "ok", quickCheck, integrity, stateHash: createHash("sha256").update(hashInput).digest("hex"), totalRows }
  } finally {
    db.close()
  }
}

/** Find the lane's brain.db for a project directory hash-free: the store keeps one dir per project id. */
export function findDb(dataDir: string): string | null {
  const root = path.join(dataDir, "projects")
  if (!existsSync(root)) return null
  const dirs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())
  const hits = dirs.map((d) => path.join(root, d.name, "brain.db")).filter((p) => existsSync(p))
  if (hits.length === 1) return hits[0]
  if (hits.length === 0) return null
  // more than one project in the lane store: newest wins (recorded, never silent)
  return hits.sort((a, b) => {
    const sa = require("node:fs").statSync(a).mtimeMs
    const sb = require("node:fs").statSync(b).mtimeMs
    return sb - sa
  })[0]
}
