// Portable brain database layer. Resolves the sqlite driver per runtime
// (#db: bun:sqlite under Bun, better-sqlite3 under Node) and exposes the same
// API surface the ported indexer/engine expect: getInstance returns a drizzle
// database (chain API), getRawInstance returns the raw driver handle.
import { openDatabase } from "#db"
import type { CoreDatabase } from "#db"
import path from "path"
import { mkdirSync, existsSync } from "fs"
import * as BrainSchema from "./brain.sql"
// RESOLVED 2026-10-02 (branch consolidation): a UNION. Each side added a
// distinct schema helper that this module calls, and neither set is a superset
// of the other -- dropping either would leave a column/index unensured at open.
//   local:  ensureSymbolSupertypesColumn   (symbol.supertypes)
//   remote: ensureSymbolSourceTextColumn, ensureQueryShapeIndexes
import { ensureSchema, migrateSchemaColumns, ensureAnnotationTable, ensureHealthIndexes, cleanupOrphanedFkRows, ensurePlannerStats, ensureEmbeddingBlobColumn, ensureSymbolDeclarationColumn, ensureFileMetadataColumn, ensureSymbolSupertypesColumn, ensureSymbolSourceTextColumn, ensureQueryShapeIndexes, dropRemovedQueryCacheTable, ensureRelationshipTargetBasisColumn, ensureRelationshipEvidenceClassColumn, ensureSecurityFlowTable, ensureProjectMetaTable, ensureBridgeFactTables, SCHEMA_VERSION, SCHEMA_MIGRATION_NAME } from "./schema-ddl"
import { bbProjectsDir } from "../util/bb-data-dir"

export type { CoreDatabase, CoreStatement } from "#db"

export interface BrainStats {
  files: number
  symbols: number
  relationships: number
  imports: number
}

const rawInstances = new Map<string, CoreDatabase>()
const drizzleInstances = new Map<string, any>()
const pathOverrides = new Map<string, string>()

/**
 * If a cached raw handle's database file no longer exists on disk, the handle
 * points at an unlinked inode: writing through it raises
 * SQLITE_READONLY_DBMOVED (e.g. after a project's DB was reset or recreated
 * under a long-running process, like re-indexing a project whose old index
 * was deleted). Drop the cache entry so the next access opens the current
 * file fresh instead of reusing a dead handle.
 *
 * Deliberately NOT closed here: the handle may still be referenced by long-
 * lived callers (the indexer worker pool, the background embedding queue,
 * or any code that captured it earlier), and closing it under them would
 * raise "Cannot use a closed database". Unregistering only lets those
 * existing uses finish (their writes go to the unlinked inode and are
 * safely ignored) while future lookups get a fresh handle.
 */
function evictStaleRawHandle(cacheKey: string): void {
  if (rawInstances.has(cacheKey)) rawInstances.delete(cacheKey)
}

function resolveDbPath(projectId: string): string {
  return pathOverrides.get(projectId) ?? BrainDatabase.getDbPath(projectId)
}

// ── P2-6: READ-SURFACE SCHEMA COMPATIBILITY (the old-index incident) ─────────
//
// A read tool opens the index through the byte-read-only path, which by design
// runs NO migrations (that path must not move the WAL just because somebody
// asked a question). An index written by an OLDER bb build therefore lacks
// columns/tables this build's read queries reference, and the first such query
// used to fail with a raw SQLite error (`no such column: r.target_basis`) — or,
// worse, a tool whose query happened to avoid the new column answered a PARTIAL
// result from the stale schema (measured on the 2026-10-17 gql-gqlgen index:
// bb_visualize and bb_security answered, bb_graph and bb_impact raised the raw
// SQLite text).
//
// WHAT THIS DOES — before the read path returns a handle, it proves the index
// carries the current READ schema for the tables every read tool touches. If it
// does not, it refuses with ONE declared, typed error naming the DB, the detected
// schema, the missing table/column(s) (bounded) and the single-command remedy.
// It never tries to migrate a read-only connection and never answers partially.
//
// WHY THE WRITE PATH IS THE REMEDY — `bb index` / `bb index --post` opens the DB
// read-write; its open path (`ensureSchemaIfNew` below) runs the additive
// migrations (ensureRelationshipTargetBasisColumn / ensureRelationshipEvidenceClassColumn
// / migrateSchemaColumns / …), which is exactly what the refusal asks the user to run.
//
// SCOPE OF THE CHECK — the five tables every read tool joins over. Additive
// tables/columns outside this set (analysis/embedding/security stores) are left
// to their own owners: requiring them here would make a refusal the write-path
// migrations cannot clear, i.e. an unfixable error, which is worse than the
// original one.
/**
 * Generated (VIRTUAL) columns that a READER never needs to see by name.
 *
 * SYS-012 made these optional for a hard reason: the reference schema below is
 * built by running `ensureSchema()` on a fresh in-memory database, so it holds
 * every column the CURRENT code can create. Requiring all of them means every
 * index written before a column was introduced is refused outright — and a read
 * tool cannot migrate a read-only index, so the user's only remedy is a full
 * reindex. Adding `binding_quality` that way made 1,073 of 1,074 indexed
 * projects unreadable on this machine.
 *
 * A column belongs here ONLY when no read query selects it by name. Its value is
 * derivable in SQL from data every version stores (`binding_quality` is a pure
 * function of `metadata.bindingBasis`; see `bindingQualitySql`). Anything a
 * reader still selects — `target_basis`, `evidence_class` — stays REQUIRED,
 * because there the column's absence would produce a silently wrong answer
 * rather than a computable one.
 */
const READ_OPTIONAL_GENERATED_COLUMNS = new Set<string>([
  "brain_relationship.binding_quality",
])

const READ_SCHEMA_REQUIRED_TABLES = [
  "brain_file",
  "brain_symbol",
  "brain_relationship",
  "brain_import",
  "brain_index_status",
] as const

const READ_SCHEMA_REMEDIATION = "bb index --post <project-dir>  (or: bb index <project-dir>)"

export interface SchemaIncompatibleDetails {
  projectId: string
  dbPath: string
  detectedSchemaVersion: number | null
  detectedMigrationName: string | null
  expectedSchemaVersion: number
  expectedMigrationName: string
  missing: string[]
  missingTotal: number
  remediation: string
}

/** Declared refusal for a read-only index written by an older bb build. */
export class SchemaIncompatibleError extends Error {
  readonly code = "BB_SCHEMA_INCOMPATIBLE"
  readonly details: SchemaIncompatibleDetails
  constructor(details: SchemaIncompatibleDetails) {
    const shown = details.missing.slice(0, 8).join(", ")
    const more = details.missingTotal > 8 ? ` (+${details.missingTotal - 8} more)` : ""
    super(
      `bb index schema incompatible: ${details.dbPath} was written by an older bb build ` +
        `(detected schema v${details.detectedSchemaVersion ?? "?"}/${details.detectedMigrationName ?? "unknown"}; ` +
        `this build requires v${details.expectedSchemaVersion}/${details.expectedMigrationName}). ` +
        `Missing from the index: ${shown}${more}. Read tools cannot migrate a read-only index. ` +
        `Remedy: run \`${details.remediation}\` to migrate it in place, then retry.`,
    )
    this.name = "SchemaIncompatibleError"
    this.details = details
  }
}

let readSchemaReference: Map<string, string[]> | null = null

function collectTableColumns(raw: CoreDatabase): Map<string, string[]> {
  const tables = raw
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>
  const out = new Map<string, string[]>()
  for (const { name } of tables) {
    if (!/^[A-Za-z0-9_]+$/.test(name)) continue
    // table_xinfo, not table_info: VIRTUAL GENERATED columns (target_basis /
    // evidence_class) are hidden from table_info and are exactly what an old
    // index is missing.
    const columns = (raw.prepare(`PRAGMA table_xinfo("${name}")`).all() as Array<{ name: string }>).map((c) => c.name)
    out.set(name, columns)
  }
  return out
}

/** Columns of a freshly-ensured CURRENT schema, built once per process in memory. */
function readSchemaReferenceColumns(): Map<string, string[]> {
  if (readSchemaReference) return readSchemaReference
  const memory = openDatabase(":memory:")
  try {
    ensureSchema(memory)
    readSchemaReference = collectTableColumns(memory)
    return readSchemaReference
  } finally {
    try { memory.close() } catch {}
  }
}

function detectedSchema(raw: CoreDatabase): { version: number | null; migrationName: string | null } {
  try {
    const row = raw
      .prepare("SELECT version, migration_name AS migrationName FROM brain_schema_version ORDER BY version DESC LIMIT 1")
      .get() as { version?: number; migrationName?: string } | undefined
    return {
      version: typeof row?.version === "number" ? row.version : null,
      migrationName: row?.migrationName ?? null,
    }
  } catch {
    return { version: null, migrationName: null }
  }
}

/**
 * Throws SchemaIncompatibleError when an open read-only index does not carry the
 * current read schema. Bounded: introspection of five tables, once per cold open.
 */
export function assertReadSchemaCompatible(raw: CoreDatabase, projectId: string, dbPath: string): void {
  const reference = readSchemaReferenceColumns()
  const actual = collectTableColumns(raw)
  const missing: string[] = []
  for (const table of READ_SCHEMA_REQUIRED_TABLES) {
    const requiredColumns = reference.get(table)
    if (!requiredColumns) continue
    const present = actual.get(table)
    if (!present) {
      missing.push(`${table} (table)`)
      continue
    }
    const presentSet = new Set(present)
    for (const column of requiredColumns) {
      if (READ_OPTIONAL_GENERATED_COLUMNS.has(`${table}.${column}`)) continue
      if (!presentSet.has(column)) missing.push(`${table}.${column}`)
    }
  }
  if (missing.length === 0) return
  const schema = detectedSchema(raw)
  throw new SchemaIncompatibleError({
    projectId,
    dbPath,
    detectedSchemaVersion: schema.version,
    detectedMigrationName: schema.migrationName,
    expectedSchemaVersion: SCHEMA_VERSION,
    expectedMigrationName: SCHEMA_MIGRATION_NAME,
    missing,
    missingTotal: missing.length,
    remediation: READ_SCHEMA_REMEDIATION,
  })
}

function isBun(): boolean {
  return typeof (globalThis as any).Bun !== "undefined"
}

async function buildDrizzle(raw: CoreDatabase): Promise<any> {
  // drizzle rc.2 takes { client }, not the raw driver — passing the driver
  // object directly silently opens a NEW empty in-memory database.
  if (isBun()) {
    const { drizzle } = await import("drizzle-orm/bun-sqlite")
    return (drizzle as any)({ client: raw.native as any }, { schema: BrainSchema })
  }
  const { drizzle } = await import("drizzle-orm/better-sqlite3")
  return (drizzle as any)({ client: raw.native as any }, { schema: BrainSchema })
}

  function ensureSchemaIfNew(raw: CoreDatabase): void {
    const hasFile = raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='brain_file'").get()
    if (!hasFile) {
      ensureSchema(raw)
    } else {
      // M22.W2: a pre-existing DB that already has tables skips fresh schema
      // creation, but must still run the idempotent column migrations (e.g.
      // brain_index_status.status) or a legacy DB can crash the indexer's
      // status write with "no column named status".
      migrateSchemaColumns(raw)
      // M52.P1 (#721): the bb_health covering index must exist on pre-existing
      // DBs too — they are exactly the large, long-lived indexes that need it.
      // M50.A2 (#764): it also self-heals core traversal indexes; if any was
      // actually recreated, existing planner stats are stale for it, so stats
      // are rebuilt immediately (repair-path ANALYZE only — steady state
      // remains absence-only, see ensurePlannerStats).
      const idxHeal = ensureHealthIndexes(raw)
      if (idxHeal.recreated > 0) {
        try {
          raw.exec("ANALYZE")
        } catch {}
      }
      // M50.A2 (#764): legacy DBs without sqlite_stat1 get planner statistics
      // built once at open (absence-only; presence costs zero). The measured
      // alternative was the planner scanning every brain_symbol row per graph
      // hop on user machines.
      ensurePlannerStats(raw)
      // M54.P1 (#727): heal FK-OFF-era orphan rows (bun wrote them for years;
      // measured 4,154 on the real repo) BEFORE any write path runs under the
      // now-enabled enforcement. Idempotent; conforming DBs delete 0 rows.
      cleanupOrphanedFkRows(raw)
      // M28.A1: the annotation store must exist on pre-existing DBs too
      // (additive, idempotent) — bb_annotate writes where every editor reads.
      ensureAnnotationTable(raw)
      // P1-1 phase 2: project-scoped identity metadata (`go_module_path`,
      // `go_module_dir`, `last_embed_outcome`). The fresh-database path has
      // created this table since it was introduced, but THIS path — the one every
      // pre-existing index takes when it is opened — never did, so an index built
      // by an earlier version had no `brain_project_meta` and the Go module
      // identity read threw `no such table`, which failed the whole storeResults
      // batch and left files missing from the DB. Additive and idempotent, so
      // conforming databases pay one `CREATE TABLE IF NOT EXISTS`.
      ensureProjectMetaTable(raw)
      // Cross-language bridge facts (two-plane model): pre-existing indexes
      // must read AND be able to store bridge facts on the next index.
      ensureBridgeFactTables(raw)
      // M50.A2 (#764): dense-vector accelerator column for semantic reads.
      // Additive metadata-only ALTER (O(1)); reads without it fall back to the
      // JSON column, so an old DB behaves exactly as before until it is filled.
      ensureEmbeddingBlobColumn(raw)
      // #612: declaration/definition column read by name resolution.
      // Additive metadata-only ALTER (O(1)); pre-#612 rows stay NULL, which the
      // resolver reads as "definition", i.e. exactly the previous ordering.
      // Wiring this into the fresh-DB branch alone is the documented way these
      // migrations go missing (the M22.W2 comment above): the DB every editor
      // and verifier opens is a PRE-EXISTING one.
      ensureSymbolDeclarationColumn(raw)
      // M60/SDJ-8: type hierarchy for the cross-file `overrides` retarget. Same
      // reason it is here and not only in the fresh-DB branch: the database every
      // editor and verifier opens is a PRE-EXISTING one.
      ensureSymbolSupertypesColumn(raw)
      ensureFileMetadataColumn(raw)
      // The symbol body, so content search can reach a word that appears only
      // inside a function. Without it a project indexed before this column
      // existed has NO searchable body, and the indexer's own INSERT fails with
      // "no column named source_text" — measured on the first run of this
      // change, which is why the migration is wired on the same open path as
      // every other additive column rather than only on fresh databases.
      ensureSymbolSourceTextColumn(raw)
      // INBOUND MODEL: the resolution basis of every relationship target. Same rule as the columns above —
      // the database every editor and verifier opens is a PRE-EXISTING one, so a migration wired only into
      // fresh-DB creation is a column nobody has. VIRTUAL GENERATED, so the ALTER computes legacy rows on
      // read with no backfill writes and the resolver's own updates keep it correct.
      ensureRelationshipTargetBasisColumn(raw)
      // Pattern scans: the narrow computed evidence column and the covering index
      // over the columns every pattern query reads. Additive + idempotent.
      ensureRelationshipEvidenceClassColumn(raw)
      // Indexes a READ-heavy tool needs, on an already-created database. Wiring this
      // only into the DDL is how an index nobody has gets written: the database every
      // editor opens is a pre-existing one. MEASURED on cargo without it,
      // bb_visualize sorted all 40,595 symbols on every call (570.6 ms, min of 6);
      // 2.8 ms with it, and the temp B-tree sort disappears from the plan.
      ensureQueryShapeIndexes(raw)
      // SC-27: a table REMOVED from the DDL survives forever in every database created
      // before the removal, because nothing drops it. Measured on this project's live store:
      // `brain_query_cache` and its autoindex were still present with no producer and no
      // consumer. Deleting the DDL only fixed databases that did not exist yet.
      dropRemovedQueryCacheTable(raw)
      // P2-6 remedy completeness: the security lead store is read by bb_security
      // on the read path; an index written before this table existed must be
      // repairable by `bb index --post` (the remedy the read refusal names), so
      // the write-path open ensures it exactly like every other additive object.
      ensureSecurityFlowTable(raw)
    }
  }

export namespace BrainDatabase {
  /**
   * Point a project id at an explicit DB path (used by the opencode adapter
   * to query opencode's own brain DB at ~/.local/share/opencode/brain/<id>/).
   */
  export function registerPath(projectId: string, dbPath: string): void {
    pathOverrides.set(projectId, dbPath)
  }

  export function clearPathOverrides(): void {
    pathOverrides.clear()
  }

  export function getDbPath(projectId: string): string {
    return path.join(bbProjectsDir(), projectId, "brain.db")
  }

  export function getDbDirectory(projectId: string): string {
    return path.dirname(getDbPath(projectId))
  }

  export function getPath(projectId: string): string {
    return getDbPath(projectId)
  }

  export function getDirectory(projectId: string): string {
    return getDbDirectory(projectId)
  }

  /** Open a brain DB by explicit path (any runtime). Read-only option guards existing indexes. */
  export function openByPath(dbPath: string, options: { readonly?: boolean } = {}): CoreDatabase {
    const key = `${options.readonly ? "ro:" : "rw:"}${dbPath}`
    const cached = rawInstances.get(key)
    if (cached && !existsSync(dbPath)) evictStaleRawHandle(key)
    const fresh = rawInstances.get(key)
    if (fresh) return fresh
    const db = openDatabase(dbPath, options)
    if (!options.readonly) ensureSchemaIfNew(db)
    rawInstances.set(key, db)
    return db
  }

  /** Open the standalone ~/.bb/projects/<projectId>/brain.db and return a drizzle handle. */
  export async function getInstance(projectId: string): Promise<any> {
    const dbPath = resolveDbPath(projectId)
    if (!existsSync(path.dirname(dbPath))) mkdirSync(path.dirname(dbPath), { recursive: true })
    if (!existsSync(dbPath)) {
      // DB file was deleted/recreated: drop both cache layers so a fresh
      // drizzle wrapper is built on the new file.
      drizzleInstances.delete(projectId)
      evictStaleRawHandle(dbPath)
    }
    if (drizzleInstances.has(projectId)) return drizzleInstances.get(projectId)
    const cachedRaw = rawInstances.get(dbPath)
    const raw = cachedRaw ?? openDatabase(dbPath)
    ensureSchemaIfNew(raw)
    // M54.P1: the FK heal is a join-scan over every symbol/relationship row —
    // run it only when this process actually OPENED the file, not on every
    // uncached-drizzle call (M52 lesson: per-call scans are how bb_health hit
    // 37s). A DB dirtied by a later FK-OFF window is healed at next open.
    if (!cachedRaw) cleanupOrphanedFkRows(raw)
    rawInstances.set(dbPath, raw)
    const drizzleDb = await buildDrizzle(raw)
    drizzleInstances.set(projectId, drizzleDb)
    return drizzleDb
  }

  export const initialize = getInstance

  /**
   * Read-only drizzle handle. For a caller that queries through the query
   * builder and must not write: it shares the byte-read-only raw open (no
   * migrations, no WAL movement, loud error when the index is absent) and
   * caches its own drizzle wrapper under an `ro:` key, so a read call can never
   * reuse a read-write connection that already ran the open-path DDL.
   */
  export async function getReadOnlyInstance(projectId: string): Promise<any> {
    const key = `ro:${projectId}`
    const cached = drizzleInstances.get(key)
    if (cached) return cached
    const raw = await getRawInstance(projectId, { readonly: true })
    const drizzleDb = await buildDrizzle(raw)
    drizzleInstances.set(key, drizzleDb)
    return drizzleDb
  }

  /** Raw driver handle (CoreDatabase: prepare/exec/transaction).
   *
   * READ-ONLY OPEN (`{ readonly: true }`) — a read tool must not mutate the index
   * just by asking. The default open runs the additive migrations/healers (schema
   * columns, planner stats, FK cleanup) on every fresh process, which moves the
   * WAL and makes a plain read a write in the filesystem sense (measured: WAL
   * 2,092,992 → 2,125,952 bytes after one bb_health call; T2 measurements also
   * recorded dbUnchanged:false). The read-only path opens the file through the
   * driver's read-only mode, skips every migration/healer, and validates that the
   * file really holds an index before returning it — a missing or uninitialised
   * index is a loud error here, never an empty answer. */
  export async function getRawInstance(projectId: string, options: { readonly?: boolean } = {}): Promise<CoreDatabase> {
    const dbPath = resolveDbPath(projectId)
    if (options.readonly) {
      const roKey = `ro:${dbPath}`
      if (!existsSync(dbPath)) evictStaleRawHandle(roKey)
      const cachedRo = rawInstances.get(roKey)
      if (cachedRo) return cachedRo
      if (!existsSync(dbPath)) {
        throw new Error(`no index found for project ${projectId}: ${dbPath} — run: bb index <project>`)
      }
      const ro = openDatabase(dbPath, { readonly: true })
      const hasFile = ro.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='brain_file'").get()
      if (!hasFile) {
        try { ro.close() } catch {}
        throw new Error(`index not initialised for project ${projectId}: ${dbPath} — run: bb index <project>`)
      }
      // P2-6: an index written by an older bb build must be REFUSED here with a
      // declared, remediated error — never handed to a query that would surface a
      // raw `no such column` (or answer partially from a stale schema).
      try {
        assertReadSchemaCompatible(ro, projectId, dbPath)
      } catch (error) {
        try { ro.close() } catch {}
        throw error
      }
      rawInstances.set(roKey, ro)
      return ro
    }
    if (!existsSync(path.dirname(dbPath))) mkdirSync(path.dirname(dbPath), { recursive: true })
    if (!existsSync(dbPath)) evictStaleRawHandle(dbPath)
    const raw = rawInstances.get(dbPath) ?? openDatabase(dbPath)
    ensureSchemaIfNew(raw)
    rawInstances.set(dbPath, raw)
    return raw
  }

  export function getMemoryStats() {
    const mem = process.memoryUsage()
    return { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal }
  }

  export function close(projectId: string): void {
    const dbPath = resolveDbPath(projectId)
    drizzleInstances.delete(projectId)
    const raw = rawInstances.get(dbPath)
    if (raw) {
      try {
        raw.close()
      } catch {}
      rawInstances.delete(dbPath)
    }
  }

  export function closeAll(): void {
    for (const db of rawInstances.values()) {
      try {
        db.close()
      } catch {}
    }
    rawInstances.clear()
    drizzleInstances.clear()
  }

  /** Close an explicit-path handle AND evict its cache entry (probe safety). */
  export function closeByPath(dbPath: string): void {
    const key = `ro:${dbPath}`
    const raw = rawInstances.get(key)
    if (raw) {
      try {
        raw.close()
      } catch {}
      rawInstances.delete(key)
    }
  }

  export async function getStats(projectId: string): Promise<BrainStats> {
    const raw = await getRawInstance(projectId)
    const files = (raw.prepare("SELECT COUNT(*) as c FROM brain_file WHERE project_id = ?").get(projectId) as any)?.c ?? 0
    const symbols = (raw.prepare("SELECT COUNT(*) as c FROM brain_symbol WHERE project_id = ?").get(projectId) as any)?.c ?? 0
    const relationships = (raw.prepare("SELECT COUNT(*) as c FROM brain_relationship WHERE project_id = ?").get(projectId) as any)?.c ?? 0
    const imports = (raw.prepare("SELECT COUNT(*) as c FROM brain_import WHERE project_id = ?").get(projectId) as any)?.c ?? 0
    return { files, symbols, relationships, imports }
  }

  /**
   * M21.I3: one structured, durable indexing error. `phase` identifies where
   * it happened (discovery/parse/store/post-processing); file/language/retry/
   * fallback are preserved when known, never fabricated.
   */
  export interface IndexingErrorRecord {
    phase: string
    message: string
    file?: string
    language?: string | null
    retry?: number
    fallback?: boolean
    timestamp: number
  }

  /**
   * M21.I3: versioned performance statistics persisted per run. A bounded
   * history of recent runs is kept so a later run never erases prior evidence.
   */
  export interface IndexPerformanceStats {
    schemaVersion: 1
    runs: Array<{
      generatedAt: number
      mode: string
      noop: boolean
      phases: Record<string, number | undefined>
      counts: Record<string, number | undefined>
    }>
  }

  const MAX_INDEXING_ERRORS = 1000
  const MAX_PERF_RUNS = 10

  function parseJsonArray(value: unknown): any[] {
    if (Array.isArray(value)) return value
    if (typeof value !== "string") return []
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  export async function updateIndexStatus(
    projectId: string,
    data: {
      status?: string
      symbols?: number
      files?: number
      /** M23.P1: the indexer passes these; persisted as total_files/total_symbols. */
      filesIndexed?: number
      symbolsIndexed?: number
      // Optional relationship total for `brain_index_status.total_relationships`.
      // The column is NOT NULL DEFAULT 0; an absent value binds 0 on insert,
      // while the UPDATE arm uses COALESCE so a run that did not measure it
      // leaves the previously stored value alone.
      relationshipsIndexed?: number
      /**
       * Files COVERED by the index after this run (rows present in brain_file), persisted as
       * indexed_files. The health completeness check compares it with total_files, so it must not be
       * "parsed this run" — a no-op --changed run parsed 0 and recorded 0/218 coverage on 2026-11-01.
       */
      filesParsed?: number
      lastIndexed?: number
      error?: string
      /** M21.I3: structured errors to APPEND. Passing none never wipes prior errors. */
      errors?: IndexingErrorRecord[]
      /** M21.I3: versioned performance stats for this run. Passing null preserves prior. */
      performanceStats?: IndexPerformanceStats | null
      /** M23.P3: project path used to compute the persisted codebase fingerprint. */
      codebaseFingerprintProjectPath?: string
      /**
       * G7: the language and framework census of the indexed corpus.
       *
       * Both columns existed in the schema and NEITHER was ever written by any code path —
       * measured: `languages_detected` and `frameworks_detected` were NULL for this project
       * across every run, because `updateIndexStatus` had no parameter for them and the
       * INSERT/UPDATE never mentioned them. A column that no writer can reach is not a
       * feature with an empty value; it is a question the product asks and never answers.
       */
      languagesDetected?: string[] | null
      frameworksDetected?: string[] | null
    },
  ): Promise<void> {
    const raw = await getRawInstance(projectId)
    // M21.I3: merge, never wipe. A normal clean completion must not erase
    // previously recorded worker/WASM/parser errors.
    const existing = raw.prepare("SELECT indexing_errors, performance_stats FROM brain_index_status WHERE project_id = ?").get(projectId) as
      | { indexing_errors: string | null; performance_stats: string | null }
      | undefined
    let mergedErrors = parseJsonArray(existing?.indexing_errors)
    if (data.errors && data.errors.length > 0) {
      // ── A4: DEDUPE ON IDENTITY, NOT ON ARRAY POSITION ──────────────────────
      //
      // A single `bb index` run calls updateIndexStatus TWICE — once after the parse
      // half (parallel-indexer.ts:9365) and once to re-persist after post-processing
      // (:9558) — and BOTH pass the same `stats.structuredErrors`. This merge appended
      // unconditionally, so by the second call run 1's own errors were already in
      // `existing.indexing_errors` and got appended again.
      //
      // Measured on this project: 64 published entries, **32 distinct**, the array
      // being two byte-identical halves in the same order (verified element-by-element).
      // And the defect compounds per run rather than stopping at 2x: N runs of the same
      // failing file give N copies, capped at MAX_INDEXING_ERRORS. On a repo that runs
      // `bb index` repeatedly the published count is meaningless — and `health-provider`
      // publishes `indexingErrors.length` as "N indexing errors recorded".
      //
      // A record's identity is what a reader can act on: which phase, which file, which
      // message, which language, which attempt. `timestamp` is part of the key because
      // two genuine repeats of the same failure at different times are two facts. The
      // LAST occurrence wins, preserving most-recent-evidence ordering.
      const errorKey = (e: any): string =>
        JSON.stringify([e?.phase ?? null, e?.message ?? null, e?.file ?? null, e?.language ?? null, e?.retry ?? null, e?.timestamp ?? null])
      const seen = new Set(mergedErrors.map(errorKey))
      const fresh: any[] = []
      for (const e of data.errors as any[]) {
        const k = errorKey(e)
        if (seen.has(k)) continue
        seen.add(k)
        fresh.push(e)
      }
      mergedErrors = [...mergedErrors, ...fresh].slice(-MAX_INDEXING_ERRORS)
    } else if (data.error) {
      const legacy: IndexingErrorRecord = {
        phase: "index",
        message: data.error,
        timestamp: Date.now(),
      }
      mergedErrors = [...mergedErrors, legacy].slice(-MAX_INDEXING_ERRORS)
    }
    // If no new errors arrive, mergedErrors stays exactly as it was — never `[]`.
    const errorsJson = JSON.stringify(mergedErrors)

    let perfJson: string | null = null
    if (data.performanceStats) {
      // Prior history lives in an object-shaped JSON blob ({ schemaVersion, runs }),
      // not an array — parse it as an object so prior runs are never lost.
      let priorRuns: any[] = []
      if (existing?.performance_stats) {
        try {
          const prior = JSON.parse(existing.performance_stats)
          if (Array.isArray(prior?.runs)) priorRuns = prior.runs
        } catch { /* tampered prior blob: start history fresh rather than crash */ }
      }
      // ── DB-T11: THE SAME DOUBLE-WRITE, ONE FIELD OVER ─────────────────
      //
      // The A4 note above documents that one `bb index` run calls this function
      // TWICE (after the parse half and again after post-processing), and fixed the
      // `indexing_errors` merge for it. `runs` had the identical shape and was left
      // alone: it appended unconditionally, so the second call re-added the record
      // the first call had just written.
      //
      // Measured on this project: 10 published entries, **6 distinct `generatedAt`**,
      // four timestamps appearing exactly twice — the same compounding the A4 note
      // describes, and `health-provider` publishes `runs.length` as the history size.
      //
      // `generatedAt` is the run's identity: it is stamped once when the run starts,
      // so two records sharing it are one run written twice, while two genuinely
      // separate runs always differ. Dedupe on it, latest write winning, so a
      // re-persist after post-processing updates the run it belongs to instead of
      // appending a copy of it.
      const runKey = (r: any): string =>
        JSON.stringify([r?.generatedAt ?? null, r?.mode ?? null])
      const seenRuns = new Set<string>()
      const dedupedRuns: any[] = []
      for (let i = priorRuns.length - 1; i >= 0; i--) {
        const key = runKey(priorRuns[i])
        if (seenRuns.has(key)) continue
        seenRuns.add(key)
        dedupedRuns.unshift(priorRuns[i])
      }
      for (const r of data.performanceStats.runs) {
        const key = runKey(r)
        if (seenRuns.has(key)) {
          const at = dedupedRuns.findIndex((p) => runKey(p) === key)
          if (at >= 0) dedupedRuns[at] = r
          continue
        }
        seenRuns.add(key)
        dedupedRuns.push(r)
      }
      perfJson = JSON.stringify({
        schemaVersion: 1,
        runs: dedupedRuns.slice(-MAX_PERF_RUNS),
      })
    } else if (existing?.performance_stats) {
      perfJson = existing.performance_stats
    }

    // M23.P1: persist the real index counts. Callers pass filesIndexed/
    // symbolsIndexed (the indexer's own totals); the older files/symbols keys
    // are honored for backward compatibility. indexed_files is written too,
    // since health-provider reads it and it was never populated before.
    //
    // Two things were wrong here, both found by measurement rather than reading:
    //
    //  - Absent means "this call did not measure it", NOT zero. Defaulting to 0
    //    made a PARTIAL update wipe counts an earlier call had written. Caught by
    //    store-integrity asserting the counters are non-zero: a later call that
    //    passes only `performanceStats` (to refresh phase timings after
    //    post-processing) reset every counter to 0, and the status row read as
    //    empty for a fully indexed project.
    //  - But these columns are NOT NULL, so binding null fails the constraint
    //    ("NOT NULL constraint failed: brain_index_status.total_files").
    //
    // So: bind 0 (never null) on INSERT, and let the UPDATE arm's COALESCE keep
    // the existing value when the caller supplied nothing. The two halves differ
    // for a reason — NOT NULL on insert, "unmeasured" on update.
    const filesTotal = data.filesIndexed ?? data.files ?? 0
    const symbolsTotal = data.symbolsIndexed ?? data.symbols ?? 0
    const filesParsed = data.filesParsed ?? filesTotal
    // `total_relationships` exists in the schema but was never written, so it
    // sat at its DEFAULT 0 for every project, forever — a stored counter that
    // was confidently wrong rather than absent. Callers that had no relationship
    // figure pass nothing, and the column keeps its existing value rather than
    // being reset to 0 by a run that simply did not measure it.
    // `brain_index_status.total_relationships` is `NOT NULL DEFAULT 0`, so an absent
    // measurement must bind 0 rather than null — but the UPDATE arm below uses
    // COALESCE, so a run that did not measure relationships leaves whatever a
    // previous run recorded intact instead of clobbering it back to 0.
    const relationshipsTotal = data.relationshipsIndexed ?? 0
    // G7: absent stays NULL, and so does an EXPLICITLY unmeasured census.
    //
    // The first version wrote `JSON.stringify(data.languagesDetected ?? [])`, which turned a
    // deliberate `null` ("this run could not measure the census") into the string "[]" ("the
    // census is empty"). Those are the two answers this column must never confuse — the same
    // distinction the emptiness-vs-absence rule makes everywhere else in this codebase. Only a
    // real array is serialized; null and undefined both bind NULL, and the UPDATE arm's COALESCE
    // leaves a previously measured census intact.
    const languagesJson = Array.isArray(data.languagesDetected) ? JSON.stringify(data.languagesDetected) : null
    const frameworksJson = Array.isArray(data.frameworksDetected) ? JSON.stringify(data.frameworksDetected) : null

    // M23.P3: compute and persist codebase fingerprint + git identity.
    let fingerprint: string | null = null
    let gitIdentity: string | null = null
    if (data.codebaseFingerprintProjectPath) {
      try {
        const { computeCheckoutFingerprint } = await import("../ast/fingerprint")
        const cf = await computeCheckoutFingerprint(data.codebaseFingerprintProjectPath)
        fingerprint = cf.fingerprint
        gitIdentity = cf.git
      } catch {}
    }

    raw
      .prepare(
        `INSERT INTO brain_index_status (project_id, indexing_version, status, last_full_index, total_files, indexed_files, total_symbols, total_relationships, indexing_errors, performance_stats, codebase_fingerprint, codebase_git, languages_detected, frameworks_detected, time_created, time_updated)
         VALUES (?, 'v1.0.0', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%s','now') * 1000, strftime('%s','now') * 1000)
         ON CONFLICT(project_id) DO UPDATE SET
           status = COALESCE(excluded.status, status),
           last_full_index = excluded.last_full_index,
           total_files = COALESCE(excluded.total_files, total_files),
           indexed_files = COALESCE(excluded.indexed_files, indexed_files),
           total_symbols = COALESCE(excluded.total_symbols, total_symbols),
           total_relationships = COALESCE(excluded.total_relationships, total_relationships),
           indexing_errors = excluded.indexing_errors,
           performance_stats = COALESCE(excluded.performance_stats, performance_stats),
           codebase_fingerprint = COALESCE(excluded.codebase_fingerprint, codebase_fingerprint),
           codebase_git = COALESCE(excluded.codebase_git, codebase_git),
           languages_detected = COALESCE(excluded.languages_detected, languages_detected),
           frameworks_detected = COALESCE(excluded.frameworks_detected, frameworks_detected),
           time_updated = excluded.time_updated`,
      )
      .run(
        projectId,
        data.status ?? null,
        data.lastIndexed ?? Date.now(),
        filesTotal,
        filesParsed,
        symbolsTotal,
        relationshipsTotal,
        errorsJson,
        perfJson,
        fingerprint,
        gitIdentity,
        languagesJson,
        frameworksJson,
      )
  }

  /** M21.I2: read the persisted index status (complete/partial/…) for a project. */
  export async function getIndexStatus(projectId: string): Promise<{ status: string | null }> {
    const raw = await getRawInstance(projectId)
    try {
      const row = raw.prepare("SELECT status FROM brain_index_status WHERE project_id = ?").get(projectId) as { status: string | null } | undefined
      return { status: row?.status ?? null }
    } catch {
      return { status: null }
    }
  }

  /** M21.I3: read the full durable index status (status, errors, performance stats). */
  export async function getDurableIndexStatus(projectId: string): Promise<{
    status: string | null
    errors: any[]
    performanceStats: any
  }> {
    const raw = await getRawInstance(projectId)
    try {
      const row = raw.prepare("SELECT status, indexing_errors, performance_stats FROM brain_index_status WHERE project_id = ?").get(projectId) as
        | { status: string | null; indexing_errors: string | null; performance_stats: string | null }
        | undefined
      // Each field is parsed independently: a tampered performance_stats blob
      // must not lose the error read, and vice versa.
      let performanceStats: any = null
      if (row?.performance_stats) {
        try {
          const parsed = JSON.parse(row.performance_stats)
          performanceStats = parsed && typeof parsed === "object" ? parsed : null
        } catch {
          performanceStats = null
        }
      }
      return {
        status: row?.status ?? null,
        errors: parseJsonArray(row?.indexing_errors),
        performanceStats,
      }
    } catch {
      return { status: null, errors: [], performanceStats: null }
    }
  }
}
