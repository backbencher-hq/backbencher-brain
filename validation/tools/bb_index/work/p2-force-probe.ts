// P2-FORCE: what does `bb index --force` actually destroy and re-create?
//
// The descriptor calls --force "the full re-parse, not the required first step". Another
// workstream recorded it destroying 24,959 relationships. The question a user needs answered
// is not "does it re-parse" but "does everything come BACK" — a column that silently does not
// return is a loss the warning understates. So this probe snapshots every fact table before
// and after and compares row counts AND content digests, not just totals.
import Database from "better-sqlite3"
import { createHash } from "node:crypto"
import { readdirSync, existsSync } from "node:fs"
import path from "node:path"

const LANE = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_index"
const DATA = process.env.BB_DATA_DIR ?? path.join(LANE, "bbdata-p2-force")

const VOLATILE = new Set([
  "time_created", "time_updated", "last_modified", "indexed_at", "last_indexed_at",
  "created_at", "updated_at", "computed_at", "generatedAt", "embedding_updated_at",
  "last_updated", "performance_stats", "last_full_index", "last_incremental_index",
  "embedding_vector", "embedding_blob", "project_id",
])
/**
 * Time keys INSIDE `metadata`'s JSON. A column-name test cannot see these, and without this
 * the first run of this probe reported `brain_relationship: CONTENT differs` across a --force
 * that had in fact preserved all 60 relationship identities byte for byte — the diff was
 * `metadata`'s own `inferredAt`/`inputVersions`. That is an INSTRUMENT bug, not a finding, and
 * it is normalised here rather than being reported as data loss (IDX-004's lesson).
 */
const TIME_KEYS = new Set(["inferredAt", "inputVersions", "generatedAt", "timestamp", "at", "computedAt", "updatedAt"])

function normalise(v: any): string {
  if (v === null || v === undefined) return "\u0000null"
  const raw = String(v)
  if (!raw.startsWith("{") && !raw.startsWith("[")) return raw
  try {
    const walk = (x: any): any => {
      if (Array.isArray(x)) return x.map(walk)
      if (x && typeof x === "object") {
        const o: any = {}
        for (const k of Object.keys(x).sort()) o[k] = TIME_KEYS.has(k) ? "<time>" : walk(x[k])
        return o
      }
      return x
    }
    return JSON.stringify(walk(JSON.parse(raw)))
  } catch { return raw }
}
const ACCEL = /^brain_symbol_content_fts/

function dbPath(): string {
  const root = path.join(DATA, "projects")
  const hits = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(root, d.name, "brain.db"))
    .filter((p) => existsSync(p))
  if (hits.length === 0) throw new Error("no db under " + root)
  return hits[0]
}

export function snapshot(): Record<string, { rows: number; digest: string }> {
  const db = new Database(dbPath(), { readonly: true })
  try {
    const out: Record<string, { rows: number; digest: string }> = {}
    const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as any[]).map((r) => r.name)
    for (const t of tables) {
      const cols = (db.prepare(`PRAGMA table_xinfo("${t}")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name)
      const content = cols.filter((c) => !VOLATILE.has(c))
      let rows: any[] = []
      try { rows = content.length === 0 ? [] : (db.prepare(`SELECT ${content.map((c) => `"${c}"`).join(",")} FROM "${t}"`).all() as any[]) } catch { continue }
      const canon = rows.map((r) => content.map((c) => normalise(r[c])).join("\u0001")).sort()
      out[t] = { rows: rows.length, digest: createHash("sha256").update(canon.join("\u0002")).digest("hex").slice(0, 12) }
    }
    return out
  } finally { db.close() }
}

const FACT = ["brain_file", "brain_symbol", "brain_relationship", "brain_import", "brain_semantic_embedding", "brain_taint", "brain_index_status"]

export function diff(before: Record<string, any>, after: Record<string, any>): { lost: string[]; gained: string[]; changed: string[] } {
  const lost: string[] = [], gained: string[] = [], changed: string[] = []
  for (const t of FACT) {
    const b = before[t], a = after[t]
    if (!b || !a) continue
    if (a.rows < b.rows) lost.push(`${t}: ${b.rows} -> ${a.rows} (-${b.rows - a.rows})`)
    else if (a.rows > b.rows) gained.push(`${t}: ${b.rows} -> ${a.rows} (+${a.rows - b.rows})`)
    else if (a.digest !== b.digest) changed.push(`${t}: same row count, CONTENT differs`)
  }
  return { lost, gained, changed }
}

export function report(label: string, before: any, after: any): void {
  const d = diff(before, after)
  console.log(`\n=== ${label} ===`)
  for (const t of FACT) if (before[t] && after[t]) console.log(`  ${t.padEnd(28)} ${String(before[t].rows).padStart(7)} -> ${String(after[t].rows).padStart(7)}  ${before[t].digest === after[t].digest ? "identical" : "CHANGED"}`)
  console.log(`  LOST: ${d.lost.length ? d.lost.join("; ") : "nothing"}`)
  console.log(`  GAINED: ${d.gained.length ? d.gained.join("; ") : "nothing"}`)
  console.log(`  CONTENT-CHANGED: ${d.changed.length ? d.changed.join("; ") : "nothing"}`)
}

if (process.argv[2] === "before") console.log(JSON.stringify(snapshot()))
else if (process.argv[2] === "after") {
  const before = JSON.parse(process.env.P2_BEFORE ?? "{}")
  report(process.env.P2_LABEL ?? "diff", before, snapshot())
}
