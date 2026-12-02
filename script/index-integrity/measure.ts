// script/index-integrity/measure.ts — the MEASUREMENT BACKBONE for the index &
// cross-language defect ledger (docs/index-integrity/DEFECT-LEDGER.md).
//
// WHY THIS FILE EXISTS
//
//   The ledger's own closing rule: "Every FIXED claim must carry a re-measurement
//   of the same query, recorded as before -> after. A fix with no before/after
//   pair is not accepted." A number in a commit message cannot be re-measured;
//   a script can. This file is that script, and every metric it emits is a plain
//   number/string/array so that two reports are a mechanical diff, not an
//   opinion (see script/index-integrity/diff-measure.ts).
//
// WHAT IT MEASURES (each section names the ledger ids it makes falsifiable)
//
//   counts         A1/A2/A3  files, symbols, relationships, imports, embeddings
//                            by model+dimension
//   resolution     D1-D4/D9  per-relationship-type resolved/unresolved + percent,
//                            plus typescript-only and src/-only breakdowns, and
//                            the import TABLE vs import EDGES split behind D1
//   integrity      D5/D7/D8  orphan symbols, dangling targets, sourceless edges,
//                            duplicate edge groups keyed (src,tgt,type,line),
//                            self-edges, per-type self-edge counts
//   cross_language C2/C3/I1/I2  is_cross_language count, bridge_mechanism
//                            distribution, and the "would qualify" predicate
//                            (source-file language != target-file language, both
//                            resolvable) with its dominant target-name classes
//   fts            B1/B2/B3  row counts of the content FTS table and its _idx /
//                            _content / _docsize shadow tables, plus the wall-clock
//                            latency of the REAL content-search path for a fixed
//                            term ("stampProvenance") and what that path returned
//   scope          A1/A2/A3  symbols under docs/*/evidence/, symbols from
//                            json+markdown, source_text bytes by language
//   semantics      E1-E9      docstring coverage, is_declaration coverage, vector
//                            coverage by symbol kind, duplicate content_hash
//                            groups, embeddings older than their symbol,
//                            similarity_threshold distribution
//   enrichment     F1-F5      criticality / frequency / layerFlow distributions
//                            and the distinct inferredAt count
//   classification G1/G5/G6/G7/G12  framework_type distribution, NULL
//                            is_documentation / is_config_file counts,
//                            is_test_file counts and the fixture path sample
//   errors         A4/H1/H2   indexing_errors by phase/language/message, files
//                            carrying an error_report by language, and the
//                            "bypassing broken node" count
//   stores         B4/C4/C5/F7  the zero-row tables the ledger names (query cache,
//                            taint, analysis, annotations) + security flows
//   status         A5/G7/G10/G11  the brain_index_status row, performance_stats
//                            runs, and the recorded bottlenecks / empty
//                            circular_dependencies + contract_drift
//   complexity     G2/G3/G4/G8/G9  complexity histogram, oversized symbols, top
//                            files by symbol count, files yielding 0 symbols
//   confidence     D10       confidence distribution
//   names          D11/D12   duplicate qualified_name groups, names <= 2 chars
//   macro_fixture  J1-J4     OPTIONAL: CHECK() call-edge binding for the macro
//                            fixture project — which header each caller binds to
//                            and at what confidence
//
// READ-ONLY BY CONSTRUCTION. The connection is opened readonly AND carries
// `query_only=ON`, so even a statement that tried to write cannot. Measuring an
// index must never change it.
//
// NOT A GATE. This exits 0 whenever it produced a report (even a partial one):
// a section that cannot be read records {"error": "..."} and the run continues,
// because a partially-written index must still produce a usable baseline rather
// than block. diff-measure.ts is what turns two reports into a verdict.
//
// Run:
//   npx tsx script/index-integrity/measure.ts                     # default project
//   npx tsx script/index-integrity/measure.ts --project-id=<id>   # explicit
//   npx tsx script/index-integrity/measure.ts --project-path=.    # derive the id
//   npx tsx script/index-integrity/measure.ts --fixture=<id>      # macro fixture
//   npx tsx script/index-integrity/measure.ts --out=report.json   # also write file
//   npx tsx script/index-integrity/measure.ts --only=counts,integrity
//   npx tsx script/index-integrity/measure.ts --cli-latency       # also time `bb`
//
// Env: BB_DATA_DIR — where project indexes live (default ~/.bb)

import { existsSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import Database from "better-sqlite3"
import { bbProjectsDir } from "../../src/util/bb-data-dir"
import { getProjectId } from "../../src/util/project-id"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const DEFAULT_PROJECT_ID = "1d3d57103be91b8f9716d70199fe28a3f39245d9"
const DEFAULT_MACRO_FIXTURE_ID = "088b203c1e20bc17ed7f915d679822f7d258bc89"
const FTS_FIXED_TERM = "stampProvenance"
const SCHEMA = "bb-index-integrity-measure/v1"

// ── argv ─────────────────────────────────────────────────────────────────────
type Argv = {
  projectId: string
  fixtureId: string | null
  out: string | null
  only: string[] | null
  cliLatency: boolean
  quiet: boolean
}

function parseArgv(argv: string[]): Argv {
  const out: Argv = {
    projectId: DEFAULT_PROJECT_ID,
    fixtureId: null,
    out: null,
    only: null,
    cliLatency: false,
    quiet: false,
  }
  const read = (arg: string, i: number): { value: string; next: number } => {
    const eq = arg.indexOf("=")
    if (eq >= 0) return { value: arg.slice(eq + 1), next: i }
    return { value: argv[i + 1] ?? "", next: i + 1 }
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--cli" || arg === "--cli-latency") out.cliLatency = true
    else if (arg === "--quiet") out.quiet = true
    else if (arg.startsWith("--project-id")) {
      const r = read(arg, i)
      out.projectId = r.value
      i = r.next
    } else if (arg.startsWith("--project-path") || arg.startsWith("--project=")) {
      const r = read(arg, i)
      out.projectId = getProjectId(r.value)
      i = r.next
    } else if (arg.startsWith("--fixture")) {
      const r = read(arg, i)
      out.fixtureId = r.value || DEFAULT_MACRO_FIXTURE_ID
      i = r.next
    } else if (arg.startsWith("--out")) {
      const r = read(arg, i)
      out.out = r.value
      i = r.next
    } else if (arg.startsWith("--only")) {
      const r = read(arg, i)
      out.only = r.value.split(",").map((s) => s.trim()).filter(Boolean)
      i = r.next
    } else if (!arg.startsWith("--") && arg.length > 0) {
      // A bare positional is a project id: `measure.ts <projectId>`.
      out.projectId = arg
    }
  }
  return out
}

// ── sqlite ───────────────────────────────────────────────────────────────────
type Db = Database.Database
type Row = Record<string, unknown>

function dbPathFor(projectId: string): string {
  return path.join(bbProjectsDir(), projectId, "brain.db")
}

/**
 * Read-only handle. `readonly: true` refuses any write at the driver level and
 * `query_only=ON` refuses it at the SQLite level too, so this file cannot mutate
 * the index it measures even by accident.
 *
 * The fallback exists for one measured reason: while an index run is in flight a
 * second process can hold the WAL in a state a strict readonly open will not
 * recover. Rather than fail the whole report for a transient lock, we retry with
 * a normal open + query_only (no statement here writes) and RECORD which mode
 * was used, so a reader can see the difference.
 */
function openReadOnly(dbPath: string): { db: Db; mode: string } {
  try {
    const db = new Database(dbPath, { readonly: true, fileMustExist: true })
    db.pragma("busy_timeout = 30000")
    db.pragma("query_only = ON")
    return { db, mode: "readonly" }
  } catch (error) {
    const db = new Database(dbPath, { fileMustExist: true })
    db.pragma("busy_timeout = 30000")
    db.pragma("query_only = ON")
    return { db, mode: `query_only_fallback (readonly open failed: ${(error as Error).message})` }
  }
}

function one(db: Db, sql: string, ...params: unknown[]): Row | null {
  const row = db.prepare(sql).get(...(params as never[])) as Row | undefined
  return row ?? null
}

function all(db: Db, sql: string, ...params: unknown[]): Row[] {
  return db.prepare(sql).all(...(params as never[])) as Row[]
}

function scalar(db: Db, sql: string, ...params: unknown[]): number {
  const row = one(db, sql, ...params)
  if (!row) return 0
  const value = Object.values(row)[0]
  return Number(value ?? 0)
}

/** Percent with 2-decimal rounding; null when the denominator is zero (never 0). */
function pct(n: number, d: number): number | null {
  if (!d) return null
  return Math.round((n / d) * 10000) / 100
}

function num(value: unknown): number {
  return Number(value ?? 0)
}

function str(value: unknown): string {
  return value == null ? "<null>" : String(value)
}

/** Count rows of a table, returning -1 (not 0) when the table is absent. */
function tableRowCount(db: Db, table: string): number {
  const exists = one(db, "SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name = ?", table)
  if (!exists) return -1
  return scalar(db, `SELECT COUNT(*) FROM "${table}"`)
}

// ── report plumbing ──────────────────────────────────────────────────────────
type Section = Record<string, unknown>
const durations: Record<string, number> = {}
const failures: string[] = []

/**
 * Run one section in isolation. A section that throws becomes
 * `{ error: "<message>" }` — one missing table or a transient lock must not kill
 * the whole report, and the absence must be recorded rather than printed as a
 * zero (a zero reads as "measured, and it is fine").
 */
function section(name: string, fn: () => Section): Section {
  const started = process.hrtime.bigint()
  try {
    const body = fn()
    const ms = Number((process.hrtime.bigint() - started) / 1000000n)
    durations[name] = ms
    return { ...body, _durationMs: ms }
  } catch (error) {
    const ms = Number((process.hrtime.bigint() - started) / 1000000n)
    durations[name] = ms
    const message = (error as Error)?.message ?? String(error)
    failures.push(`${name}: ${message}`)
    return { error: message, _durationMs: ms }
  }
}

const shouldRun = (argv: Argv, name: string): boolean => !argv.only || argv.only.includes(name)

// ── sections ─────────────────────────────────────────────────────────────────

function measureCounts(db: Db): Section {
  const files = scalar(db, "SELECT COUNT(*) FROM brain_file")
  const symbols = scalar(db, "SELECT COUNT(*) FROM brain_symbol")
  const relationships = scalar(db, "SELECT COUNT(*) FROM brain_relationship")
  const imports = scalar(db, "SELECT COUNT(*) FROM brain_import")
  const embeddings = scalar(db, "SELECT COUNT(*) FROM brain_semantic_embedding")
  const embeddingsByModel = all(
    db,
    `SELECT embedding_model AS model, vector_dimension AS dimension, COUNT(*) AS rows
       FROM brain_semantic_embedding GROUP BY 1, 2 ORDER BY rows DESC`,
  ).map((r) => ({ model: str(r.model), dimension: num(r.dimension), rows: num(r.rows) }))
  const symbolsByType = all(
    db,
    "SELECT symbol_type AS kind, COUNT(*) AS rows FROM brain_symbol GROUP BY 1 ORDER BY rows DESC LIMIT 10",
  ).map((r) => ({ kind: str(r.kind), rows: num(r.rows) }))
  return {
    files,
    symbols,
    relationships,
    imports,
    embeddings,
    embeddings_by_model_and_dimension: embeddingsByModel,
    top_symbol_kinds: symbolsByType,
    symbols_per_file_avg: files ? Math.round((symbols / files) * 100) / 100 : null,
    relationships_per_symbol_avg: symbols ? Math.round((relationships / symbols) * 100) / 100 : null,
  }
}

function measureResolution(db: Db): Section {
  // Per relationship type: total, target-resolved, sourceless source, external
  // target, mean confidence. `resolved` means "the target is a stored symbol" —
  // the same predicate the ledger used for D2/D4/D9.
  const byType = all(
    db,
    `SELECT relationship_type AS type,
            COUNT(*) AS total,
            SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
            SUM(CASE WHEN target_external IS NOT NULL THEN 1 ELSE 0 END) AS external_target,
            SUM(CASE WHEN source_symbol_id IS NULL THEN 1 ELSE 0 END) AS sourceless,
            ROUND(AVG(confidence), 4) AS mean_confidence
       FROM brain_relationship
      GROUP BY 1 ORDER BY total DESC`,
  ).map((r) => {
    const total = num(r.total)
    const resolved = num(r.resolved)
    return {
      type: str(r.type),
      total,
      resolved,
      unresolved: total - resolved,
      percent_resolved: pct(resolved, total),
      percent_unresolved: pct(total - resolved, total),
      external_target: num(r.external_target),
      sourceless_source: num(r.sourceless),
      mean_confidence: r.mean_confidence == null ? null : num(r.mean_confidence),
    }
  })
  const total = byType.reduce((sum, r) => sum + r.total, 0)
  const resolved = byType.reduce((sum, r) => sum + r.resolved, 0)

  // TS-only and src/-only breakdowns. The join is source-file scoped because the
  // ledger's D4 numbers ("TS 57.0% resolved", "src/ 65.7%") are per SOURCE file:
  // the question is "when code in this language/fileset points at something, how
  // often did it bind?".
  const scoped = (predicate: string) =>
    all(
      db,
      `SELECT r.relationship_type AS type,
              COUNT(*) AS total,
              SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_file f ON f.id = s.file_id
        WHERE ${predicate}
        GROUP BY 1 ORDER BY total DESC`,
    ).map((r) => {
      const t = num(r.total)
      const ok = num(r.resolved)
      return {
        type: str(r.type),
        total: t,
        resolved: ok,
        unresolved: t - ok,
        percent_resolved: pct(ok, t),
      }
    })

  const summarise = (label: string, rows: ReturnType<typeof scoped>) => {
    const t = rows.reduce((sum, r) => sum + r.total, 0)
    const ok = rows.reduce((sum, r) => sum + r.resolved, 0)
    return {
      label,
      total: t,
      resolved: ok,
      unresolved: t - ok,
      percent_resolved: pct(ok, t),
      by_type: rows,
    }
  }

  const ts = scoped("f.language = 'typescript'")
  const src = scoped("f.relative_path LIKE 'src/%'")
  const callsTs = ts.find((r) => r.type === "calls")
  const callsSrc = src.find((r) => r.type === "calls")

  // D1: the import TABLE and the import EDGES are two different stores. The
  // defect is that one is populated per language while the other is not.
  const importTableByLanguage = all(
    db,
    `SELECT COALESCE(f.language,'<null>') AS language,
            COUNT(*) AS rows,
            SUM(CASE WHEN i.resolved_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
            SUM(CASE WHEN i.package_name IS NULL THEN 1 ELSE 0 END) AS package_name_null
       FROM brain_import i JOIN brain_file f ON f.id = i.file_id
      GROUP BY 1 ORDER BY rows DESC`,
  ).map((r) => ({
    language: str(r.language),
    rows: num(r.rows),
    resolved: num(r.resolved),
    percent_resolved: pct(num(r.resolved), num(r.rows)),
    package_name_null: num(r.package_name_null),
  }))
  const importEdgesByLanguage = all(
    db,
    `SELECT COALESCE(f.language,'<null>') AS language, COUNT(*) AS rows
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file f ON f.id = s.file_id
      WHERE r.relationship_type = 'imports'
      GROUP BY 1 ORDER BY rows DESC`,
  ).map((r) => ({ language: str(r.language), rows: num(r.rows) }))

  return {
    types: byType,
    total,
    resolved,
    unresolved: total - resolved,
    percent_resolved: pct(resolved, total),
    d4_calls_global_percent_resolved: pct(sumResolved(byType, "calls"), sumTotal(byType, "calls")),
    typescript: summarise("typescript source files", ts),
    src_directory: summarise("src/ source files", src),
    d4_calls_typescript_percent_resolved: callsTs?.percent_resolved ?? null,
    d4_calls_src_percent_resolved: callsSrc?.percent_resolved ?? null,
    import_table_by_language: importTableByLanguage,
    import_edges_by_language: importEdgesByLanguage,
    d1_typescript_import_rows: importTableByLanguage.find((r) => r.language === "typescript")?.rows ?? null,
    d1_typescript_import_edges: importEdgesByLanguage.find((r) => r.language === "typescript")?.rows ?? null,
    d2_import_rows_percent_resolved: pct(
      importTableByLanguage.reduce((s, r) => s + r.resolved, 0),
      importTableByLanguage.reduce((s, r) => s + r.rows, 0),
    ),
  }
}

function sumTotal(rows: Array<{ type: string; total: number }>, type: string): number {
  return rows.find((r) => r.type === type)?.total ?? 0
}

function sumResolved(rows: Array<{ type: string; resolved: number }>, type: string): number {
  return rows.find((r) => r.type === type)?.resolved ?? 0
}

function measureIntegrity(db: Db): Section {
  // D5: edges whose source symbol was dropped at write time.
  const sourceless = scalar(db, "SELECT COUNT(*) FROM brain_relationship WHERE source_symbol_id IS NULL")
  const relationships = scalar(db, "SELECT COUNT(*) FROM brain_relationship")

  // Orphan symbols: the symbol's file row is gone (the FK says CASCADE, so this
  // is a real integrity break, never normal).
  const orphanSymbols = scalar(
    db,
    `SELECT COUNT(*) FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id WHERE f.id IS NULL`,
  )
  // Dangling targets: a target_symbol_id that names no stored symbol.
  const danglingTargets = scalar(
    db,
    `SELECT COUNT(*) FROM brain_relationship r
       LEFT JOIN brain_symbol t ON t.id = r.target_symbol_id
      WHERE r.target_symbol_id IS NOT NULL AND t.id IS NULL`,
  )
  const danglingSources = scalar(
    db,
    `SELECT COUNT(*) FROM brain_relationship r
       LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
      WHERE r.source_symbol_id IS NOT NULL AND s.id IS NULL`,
  )

  // D7: duplicate edge groups keyed (src,tgt,type,line).
  //
  // MEASURED CAVEAT, and the reason there are TWO numbers: SQLite groups NULL
  // together, so every sourceless edge that shares (NULL target, type, line)
  // collapses into one enormous pseudo-group. Measured on this index: the
  // NULL-inclusive key reports 693,783 redundant rows, the same key restricted
  // to rows that have a source reports 502,257 — 191,526 rows (28%) of the
  // difference are the artifact, not real redundancy. Both are emitted so a
  // fix can be diffed against whichever definition a claim used; the
  // NULL-excluded one is the honest redundancy measure.
  const dupAll = one(
    db,
    `SELECT COUNT(*) AS groups, COALESCE(SUM(c - 1), 0) AS redundant_rows
       FROM (SELECT COUNT(*) AS c FROM brain_relationship
              GROUP BY source_symbol_id, target_symbol_id, relationship_type, line_number
             HAVING COUNT(*) > 1)`,
  )
  const dupSourced = one(
    db,
    `SELECT COUNT(*) AS groups, COALESCE(SUM(c - 1), 0) AS redundant_rows
       FROM (SELECT COUNT(*) AS c FROM brain_relationship
              WHERE source_symbol_id IS NOT NULL
              GROUP BY source_symbol_id, target_symbol_id, relationship_type, line_number
             HAVING COUNT(*) > 1)`,
  )
  const dupNullLine = scalar(
    db, "SELECT COUNT(*) FROM brain_relationship WHERE source_symbol_id IS NOT NULL AND line_number IS NULL",
  )
  const dupGroups = num(dupAll?.groups)
  const dupRedundant = num(dupAll?.redundant_rows)

  // D8: self-edges, and the cyclic-containment subset specifically.
  const selfEdges = scalar(db, "SELECT COUNT(*) FROM brain_relationship WHERE source_symbol_id = target_symbol_id")
  const selfContains = scalar(
    db,
    "SELECT COUNT(*) FROM brain_relationship WHERE source_symbol_id = target_symbol_id AND relationship_type = 'contains'",
  )
  const selfByType = all(
    db,
    `SELECT relationship_type AS type, COUNT(*) AS rows FROM brain_relationship
      WHERE source_symbol_id = target_symbol_id GROUP BY 1 ORDER BY rows DESC`,
  ).map((r) => ({ type: str(r.type), rows: num(r.rows) }))
  return {
    relationships,
    orphan_symbols_file_missing: orphanSymbols,
    dangling_targets: danglingTargets,
    dangling_sources: danglingSources,
    sourceless_edges: sourceless,
    sourceless_percent: pct(sourceless, relationships),
    duplicate_edge_groups: dupGroups,
    duplicate_edge_redundant_rows: dupRedundant,
    duplicate_edge_percent_of_total: pct(dupRedundant, relationships),
    duplicate_edge_groups_sourced_only: num(dupSourced?.groups),
    duplicate_edge_redundant_rows_sourced_only: num(dupSourced?.redundant_rows),
    duplicate_edge_percent_of_total_sourced_only: pct(num(dupSourced?.redundant_rows), relationships),
    sourced_edges_without_line_number: dupNullLine,
    self_edges: selfEdges,
    self_contains_edges: selfContains,
    self_edges_by_type: selfByType,
  }
}

function measureCrossLanguage(db: Db): Section {
  const relationships = scalar(db, "SELECT COUNT(*) FROM brain_relationship")
  const flagged = scalar(db, "SELECT COUNT(*) FROM brain_relationship WHERE is_cross_language = 1")

  // C3: the bridge mechanism the cross-language pass writes.
  const bridge = all(
    db,
    `SELECT COALESCE(bridge_mechanism,'<null>') AS mechanism, COUNT(*) AS rows
       FROM brain_relationship GROUP BY 1 ORDER BY rows DESC`,
  ).map((r) => ({ mechanism: str(r.mechanism), rows: num(r.rows) }))

  // I2: the "would qualify" predicate — an edge whose SOURCE file language
  // differs from its TARGET file language, with both ends resolved to a stored
  // symbol. This is the count the flag SHOULD have produced; the dominant
  // target-name classes are fetched in the same pass because a pure collision
  // count (stdlib names matched cross-language) is what tells a real fix from a
  // count inflation. One scan, two answers.
  const wouldQualifyRows = all(
    db,
    `SELECT ta.name AS target_name, sf.language AS source_language, tf.language AS target_language,
            COUNT(*) AS rows
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file sf ON sf.id = ss.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       JOIN brain_symbol ta ON ta.id = ts.id
       JOIN brain_file tf ON tf.id = ts.file_id
      WHERE sf.language <> tf.language
      GROUP BY 1, 2, 3`,
  )
  const wouldQualify = wouldQualifyRows.reduce((sum, r) => sum + num(r.rows), 0)
  const topTargetNames = wouldQualifyRows
    .slice()
    .sort((a, b) => num(b.rows) - num(a.rows))
    .slice(0, 15)
    .map((r) => ({
      target_name: str(r.target_name),
      source_language: str(r.source_language),
      target_language: str(r.target_language),
      rows: num(r.rows),
    }))
  const wouldQualifyGroups = wouldQualifyRows.length
  const wouldQualifyTop5Share = wouldQualify
    ? Math.round(
        (topTargetNames.slice(0, 5).reduce((s, r) => s + r.rows, 0) / wouldQualify) * 10000,
      ) / 100
    : null

  return {
    relationships,
    is_cross_language_flagged: flagged,
    is_cross_language_percent: pct(flagged, relationships),
    bridge_mechanism_distribution: bridge,
    bridge_mechanism_nonnull: bridge.filter((r) => r.mechanism !== "<null>").reduce((s, r) => s + r.rows, 0),
    would_qualify_edges: wouldQualify,
    would_qualify_groups: wouldQualifyGroups,
    would_qualify_top5_share_percent: wouldQualifyTop5Share,
    would_qualify_top_target_names: topTargetNames,
    flag_gap_edges: wouldQualify - flagged,
  }
}

async function measureFts(db: Db, projectId: string, argv: Argv): Promise<Section> {
  const tables = [
    "brain_symbol_content_fts",
    "brain_symbol_content_fts_idx",
    "brain_symbol_content_fts_content",
    "brain_symbol_content_fts_docsize",
    "brain_symbol_content_fts_data",
    "brain_symbol_content_fts_meta",
    "brain_symbol_content_fts_config",
  ]
  const rowCounts: Record<string, number> = {}
  for (const table of tables) rowCounts[table] = tableRowCount(db, table)

  // The real query path, measured. This is the same engine bb_search --mode
  // content calls; it opens its own byte-readonly handle and writes nothing.
  const started = process.hrtime.bigint()
  let latencyMs: number | null = null
  let returned: number | null = null
  let totalMatches: number | null = null
  let matchMode: string | null = null
  let bodyCoverage: unknown = null
  let searchError: string | null = null
  try {
    const mod = await import(path.join(ROOT, "src/intelligence/search/content-search"))
    const results = await mod.searchContent(projectId as never, FTS_FIXED_TERM, { maxResults: 5 } as never)
    latencyMs = Math.round(Number((process.hrtime.bigint() - started) / 1000000n))
    returned = Array.isArray(results) ? results.length : null
    totalMatches = typeof (results as { totalMatches?: number }).totalMatches === "number"
      ? (results as { totalMatches?: number }).totalMatches ?? null
      : null
    matchMode = (results as { matchMode?: string }).matchMode ?? null
    // bodyCoverage is the one number that separates "nothing matched" from
    // "nothing could match" — recorded beside the latency so a zero-result
    // content search is not read as "this corpus has no such text".
    const coverage = (results as { bodyCoverage?: unknown }).bodyCoverage
    bodyCoverage = coverage && typeof coverage === "object" ? coverage : null
  } catch (error) {
    latencyMs = Math.round(Number((process.hrtime.bigint() - started) / 1000000n))
    searchError = (error as Error)?.message ?? String(error)
  }

  // Optional: the CLI invocation as a second, door-level measurement. Off by
  // default because it spawns a process; --cli-latency turns it on.
  let cliLatencyMs: number | null = null
  let cliError: string | null = null
  if (argv.cliLatency) {
    try {
      const { execFileSync } = await import("node:child_process")
      const t0 = process.hrtime.bigint()
      execFileSync(path.join(ROOT, "bin", "bb"), ["search", "--mode", "content", FTS_FIXED_TERM, "--limit", "5", "--no-auto-refresh"], {
        cwd: ROOT,
        stdio: "pipe",
        timeout: 180000,
      })
      cliLatencyMs = Math.round(Number((process.hrtime.bigint() - t0) / 1000000n))
    } catch (error) {
      cliError = (error as Error)?.message ?? String(error)
    }
  }

  const bodyCoverageResult = bodyCoverage

  return {
    fixed_term: FTS_FIXED_TERM,
    table_row_counts: rowCounts,
    fts_main_rows: rowCounts["brain_symbol_content_fts"],
    fts_idx_rows: rowCounts["brain_symbol_content_fts_idx"],
    fts_content_rows: rowCounts["brain_symbol_content_fts_content"],
    fts_docsize_rows: rowCounts["brain_symbol_content_fts_docsize"],
    fts_data_rows: rowCounts["brain_symbol_content_fts_data"],
    fts_meta_rows: rowCounts["brain_symbol_content_fts_meta"],
    content_search_latency_ms: latencyMs,
    content_search_returned: returned,
    content_search_total_matches: totalMatches,
    content_search_match_mode: matchMode,
    content_search_error: searchError,
    content_search_body_coverage: bodyCoverageResult,
    cli_content_search_latency_ms: cliLatencyMs,
    cli_content_search_error: cliError,
  }
}

function measureScope(db: Db): Section {
  // A1/A2: what the index swallowed that is not code.
  //
  // `relative_path` (not `path`) is load-bearing: `path` is ABSOLUTE, so a
  // `path LIKE '%/evidence/%'` predicate matches every file on a machine whose
  // checkout happens to live under a directory with that name. The ledger's
  // figure (196,443) reproduces from the relative path, which is portable.
  const evidenceSymbols = scalar(
    db,
    `SELECT COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.relative_path LIKE '%/evidence/%'`,
  )
  const jsonMarkdownSymbols = scalar(
    db,
    `SELECT COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.language IN ('json','markdown','md')`,
  )
  const totalSymbols = scalar(db, "SELECT COUNT(*) FROM brain_symbol")
  const jsonFiles = scalar(db, "SELECT COUNT(*) FROM brain_file WHERE language = 'json'")
  const validationJsonFiles = scalar(
    db, "SELECT COUNT(*) FROM brain_file WHERE language = 'json' AND relative_path LIKE 'validation/%'",
  )
  const evidenceJsonFiles = scalar(
    db, "SELECT COUNT(*) FROM brain_file WHERE language = 'json' AND relative_path LIKE '%/evidence/%'",
  )

  // A3: source_text bytes by language (what the index pays to store).
  const bytesByLanguage = all(
    db,
    `SELECT COALESCE(f.language,'<null>') AS language,
            SUM(LENGTH(s.source_text)) AS source_text_bytes,
            COUNT(*) AS symbols
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      GROUP BY 1 ORDER BY source_text_bytes DESC`,
  ).map((r) => ({
    language: str(r.language),
    source_text_bytes: num(r.source_text_bytes),
    symbols: num(r.symbols),
  }))
  const totalBytes = bytesByLanguage.reduce((sum, r) => sum + r.source_text_bytes, 0)

  return {
    total_symbols: totalSymbols,
    symbols_from_evidence_dirs: evidenceSymbols,
    symbols_from_evidence_dirs_percent: pct(evidenceSymbols, totalSymbols),
    symbols_from_json_and_markdown: jsonMarkdownSymbols,
    symbols_from_json_and_markdown_percent: pct(jsonMarkdownSymbols, totalSymbols),
    json_files: jsonFiles,
    json_files_under_validation: validationJsonFiles,
    json_files_under_evidence_dirs: evidenceJsonFiles,
    source_text_bytes_by_language: bytesByLanguage,
    source_text_total_bytes: totalBytes,
    source_text_json_bytes: bytesByLanguage.find((r) => r.language === "json")?.source_text_bytes ?? 0,
    source_text_typescript_bytes: bytesByLanguage.find((r) => r.language === "typescript")?.source_text_bytes ?? 0,
  }
}

function measureSemantics(db: Db): Section {
  const totalSymbols = scalar(db, "SELECT COUNT(*) FROM brain_symbol")
  const withDocstring = scalar(
    db, "SELECT COUNT(*) FROM brain_symbol WHERE docstring IS NOT NULL AND docstring <> ''",
  )
  const withDeclarationFlag = scalar(db, "SELECT COUNT(*) FROM brain_symbol WHERE is_declaration IS NOT NULL")
  const embeddings = scalar(db, "SELECT COUNT(*) FROM brain_semantic_embedding")

  // E3/E4: vector coverage by symbol kind.
  //
  // `entity_type` holds the SYMBOL KIND ("class", "property", …), not the literal
  // "symbol" — joining with `entity_type = 'symbol'` silently reports 0 vectors
  // for every kind, i.e. exactly the kind of zero that reads as a catastrophic
  // defect. The join is therefore on entity_id alone, and the kind comes from the
  // SYMBOL row so the two sides are the same vocabulary.
  const coverageByKind = all(
    db,
    `SELECT s.symbol_type AS kind,
            COUNT(*) AS symbols,
            SUM(CASE WHEN e.entity_id IS NOT NULL THEN 1 ELSE 0 END) AS embedded
       FROM brain_symbol s
       LEFT JOIN (SELECT DISTINCT entity_id FROM brain_semantic_embedding) e
              ON e.entity_id = s.id
      GROUP BY 1 ORDER BY symbols DESC LIMIT 12`,
  ).map((r) => ({
    kind: str(r.kind),
    symbols: num(r.symbols),
    embedded: num(r.embedded),
    percent_embedded: pct(num(r.embedded), num(r.symbols)),
  }))
  const classes = coverageByKind.find((r) => r.kind === "class")

  // E6: duplicate content_hash groups over the embedding store.
  const dupHash = one(
    db,
    `SELECT COUNT(*) AS groups, COALESCE(SUM(c - 1), 0) AS extra_rows
       FROM (SELECT COUNT(*) AS c FROM brain_semantic_embedding
              GROUP BY content_hash HAVING COUNT(*) > 1)`,
  )
  const distinctHash = scalar(db, "SELECT COUNT(DISTINCT content_hash) FROM brain_semantic_embedding")

  // E?: a vector older than the symbol row it describes is a stale answer
  // waiting to happen.
  const staleVectors = scalar(
    db,
    `SELECT COUNT(*) FROM brain_semantic_embedding e
       JOIN brain_symbol s ON s.id = e.entity_id
      WHERE e.last_updated < s.time_updated`,
  )

  // E8: the similarity threshold that is universally 0.7.
  const thresholds = all(
    db,
    `SELECT similarity_threshold AS threshold, COUNT(*) AS rows
       FROM brain_semantic_embedding GROUP BY 1 ORDER BY rows DESC`,
  ).map((r) => ({ threshold: r.threshold == null ? null : num(r.threshold), rows: num(r.rows) }))

  const entityTypes = all(
    db,
    `SELECT entity_type AS type, COUNT(*) AS rows FROM brain_semantic_embedding GROUP BY 1 ORDER BY rows DESC`,
  ).map((r) => ({ entity_type: str(r.type), rows: num(r.rows) }))

  return {
    symbols: totalSymbols,
    docstrings: withDocstring,
    docstring_coverage_percent: pct(withDocstring, totalSymbols),
    is_declaration_populated: withDeclarationFlag,
    is_declaration_coverage_percent: pct(withDeclarationFlag, totalSymbols),
    embeddings,
    symbol_vector_coverage_percent: pct(
      coverageByKind.reduce((s, r) => s + r.embedded, 0),
      totalSymbols,
    ),
    vector_coverage_by_symbol_kind: coverageByKind,
    class_vector_coverage_percent: classes?.percent_embedded ?? null,
    class_symbols: classes?.symbols ?? null,
    class_symbols_embedded: classes?.embedded ?? null,
    duplicate_content_hash_groups: num(dupHash?.groups),
    duplicate_content_hash_extra_rows: num(dupHash?.extra_rows),
    distinct_content_hashes: distinctHash,
    embeddings_older_than_symbol: staleVectors,
    similarity_threshold_distribution: thresholds,
    embedding_entity_types: entityTypes,
  }
}

function measureEnrichment(db: Db): Section {
  const relationships = scalar(db, "SELECT COUNT(*) FROM brain_relationship")
  const dist = (field: string) =>
    all(
      db,
      `SELECT COALESCE(json_extract(metadata, '$.${field}'), '<null>') AS value, COUNT(*) AS rows
         FROM brain_relationship GROUP BY 1 ORDER BY rows DESC`,
    ).map((r) => ({ value: str(r.value), rows: num(r.rows) }))

  // F1: one inferredAt value everywhere means the enrichment never re-ran.
  const inferredAt = all(
    db,
    `SELECT json_extract(metadata, '$.inferredAt') AS value, COUNT(*) AS rows
       FROM brain_relationship WHERE metadata IS NOT NULL
      GROUP BY 1 ORDER BY rows DESC LIMIT 10`,
  ).map((r) => ({ inferredAt: r.value == null ? null : num(r.value), rows: num(r.rows) }))
  const distinctInferredAt = scalar(
    db,
    `SELECT COUNT(DISTINCT json_extract(metadata, '$.inferredAt')) FROM brain_relationship WHERE metadata IS NOT NULL`,
  )

  const criticality = dist("criticality")
  const frequency = dist("frequency")
  const layerFlow = dist("layerFlow")

  const pick = (rows: Array<{ value: string; rows: number }>, value: string): number =>
    rows.find((r) => r.value === value)?.rows ?? 0

  return {
    relationships,
    inferred_at_distinct_count: distinctInferredAt,
    inferred_at_distribution: inferredAt,
    criticality_distribution: criticality,
    criticality_low: pick(criticality, "low"),
    criticality_high: pick(criticality, "high"),
    criticality_medium: pick(criticality, "medium"),
    criticality_null: pick(criticality, "<null>"),
    frequency_distribution: frequency,
    frequency_one_of_zero: pick(frequency, "one_of_0"),
    frequency_malformed_one_of_212: pick(frequency, "one_of_212"),
    layer_flow_distribution: layerFlow,
    layer_flow_core_to_unresolved: pick(layerFlow, "core→unresolved"),
    layer_flow_test_to_core: pick(layerFlow, "test→core"),
  }
}

function measureClassification(db: Db): Section {
  const files = scalar(db, "SELECT COUNT(*) FROM brain_file")
  const framework = all(
    db,
    `SELECT COALESCE(framework_type,'<null>') AS framework, COUNT(*) AS files
       FROM brain_file GROUP BY 1 ORDER BY files DESC`,
  ).map((r) => ({ framework: str(r.framework), files: num(r.files) }))

  const nulls = one(
    db,
    `SELECT SUM(CASE WHEN is_documentation IS NULL THEN 1 ELSE 0 END) AS documentation_null,
            SUM(CASE WHEN is_config_file IS NULL THEN 1 ELSE 0 END) AS config_file_null,
            SUM(CASE WHEN is_test_file = 1 THEN 1 ELSE 0 END) AS test_files,
            SUM(CASE WHEN is_test_file IS NULL THEN 1 ELSE 0 END) AS test_file_null
       FROM brain_file`,
  )

  // G12: the bench fixture indexed as a real test file, and the test-file set
  // itself so an accuracy sample can be read off the paths.
  const testFiles = all(
    db,
    `SELECT relative_path FROM brain_file WHERE is_test_file = 1 ORDER BY relative_path LIMIT 200`,
  ).map((r) => str(r.relative_path))
  const fixtureTestPath = "script/bench/fixtures/proj/test/cart.test.js"

  // G1: markdown table headers stored as `class`, headings as `type`.
  const markdownClasses = scalar(
    db,
    `SELECT COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.language IN ('markdown','md') AND s.symbol_type = 'class'`,
  )
  const markdownTypes = scalar(
    db,
    `SELECT COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.language IN ('markdown','md') AND s.symbol_type = 'type'`,
  )

  return {
    files,
    framework_type_distribution: framework,
    framework_unknown_files: framework.find((r) => r.framework === "unknown")?.files ?? 0,
    framework_null_files: framework.find((r) => r.framework === "<null>")?.files ?? 0,
    is_documentation_null: num(nulls?.documentation_null),
    is_config_file_null: num(nulls?.config_file_null),
    is_test_files: num(nulls?.test_files),
    is_test_file_null: num(nulls?.test_file_null),
    sample_test_files: testFiles,
    g12_fixture_test_path_indexed_as_test: testFiles.includes(fixtureTestPath),
    markdown_fake_classes: markdownClasses,
    markdown_fake_types: markdownTypes,
  }
}

function measureErrors(db: Db): Section {
  const row = one(db, "SELECT indexing_errors FROM brain_index_status")
  const raw = row?.indexing_errors
  let parsed: Array<Record<string, unknown>> = []
  if (typeof raw === "string" && raw.trim().length > 0) {
    try {
      const value = JSON.parse(raw)
      if (Array.isArray(value)) parsed = value as Array<Record<string, unknown>>
    } catch {
      parsed = []
    }
  }
  const groupBy = (field: string) => {
    const counts = new Map<string, number>()
    for (const entry of parsed) {
      const key = str(entry[field])
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return [...counts.entries()]
      .map(([value, rows]) => ({ value, rows }))
      .sort((a, b) => b.rows - a.rows)
  }

  const filesWithErrorReport = scalar(
    db, "SELECT COUNT(*) FROM brain_file WHERE error_report IS NOT NULL AND error_report <> ''",
  )
  const errorReportByLanguage = all(
    db,
    `SELECT COALESCE(language,'<null>') AS language, COUNT(*) AS files
       FROM brain_file WHERE error_report IS NOT NULL AND error_report <> ''
      GROUP BY 1 ORDER BY files DESC`,
  ).map((r) => ({ language: str(r.language), files: num(r.files) }))
  const bypassing = scalar(db, "SELECT COUNT(*) FROM brain_file WHERE error_report LIKE '%bypassing%'")

  return {
    indexing_errors_total: parsed.length,
    indexing_errors_by_phase: groupBy("phase"),
    indexing_errors_by_language: groupBy("language"),
    indexing_errors_by_message: groupBy("message"),
    error_report_files: filesWithErrorReport,
    error_report_files_by_language: errorReportByLanguage,
    files_with_bypassing_broken_node: bypassing,
  }
}

function measureStores(db: Db): Section {
  return {
    brain_query_cache: tableRowCount(db, "brain_query_cache"),
    brain_taint_flow: tableRowCount(db, "brain_taint_flow"),
    brain_security_flow: tableRowCount(db, "brain_security_flow"),
    brain_analysis_finding: tableRowCount(db, "brain_analysis_finding"),
    brain_analysis_occurrence: tableRowCount(db, "brain_analysis_occurrence"),
    brain_analysis_run: tableRowCount(db, "brain_analysis_run"),
    brain_annotation: tableRowCount(db, "brain_annotation"),
    brain_project_meta: tableRowCount(db, "brain_project_meta"),
  }
}

function measureStatus(db: Db): Section {
  const status = one(
    db,
    `SELECT status, total_files, indexed_files, total_symbols, total_relationships,
            languages_detected, frameworks_detected, performance_stats, indexing_version
       FROM brain_index_status`,
  )
  const meta = all(db, "SELECT key, value FROM brain_project_meta").map((r) => ({
    key: str(r.key),
    value: typeof r.value === "string" ? (r.value.length > 600 ? `${r.value.slice(0, 600)}…` : r.value) : str(r.value),
  }))

  let performance: Record<string, unknown> = {}
  try {
    const raw = status?.performance_stats
    if (typeof raw === "string" && raw.trim().length > 0) performance = JSON.parse(raw)
  } catch {
    performance = {}
  }
  const runs = Array.isArray(performance?.runs) ? (performance.runs as Array<Record<string, unknown>>) : []
  const totalRunMs = runs.reduce((sum, r) => sum + Number(r.totalMs ?? r.durationMs ?? 0), 0)
  const totalRunFiles = runs.reduce((sum, r) => sum + Number(r.files ?? r.totalFiles ?? 0), 0)

  const health = one(
    db,
    `SELECT circular_dependencies, contract_drift, performance_bottlenecks FROM brain_project_health`,
  )

  // E5: the dropped-embedding counter lives in brain_project_meta.
  let dropped: number | null = null
  try {
    const entry = all(db, "SELECT value FROM brain_project_meta WHERE key = 'last_embed_outcome'")[0]
    if (entry && typeof entry.value === "string") {
      const parsed = JSON.parse(entry.value) as Record<string, unknown>
      dropped = parsed.dropped == null ? null : Number(parsed.dropped)
    }
  } catch {
    dropped = null
  }

  return {
    status: str(status?.status),
    total_files: num(status?.total_files),
    indexed_files: num(status?.indexed_files),
    total_symbols: num(status?.total_symbols),
    total_relationships: num(status?.total_relationships),
    indexing_version: str(status?.indexing_version),
    languages_detected_null: status?.languages_detected == null,
    frameworks_detected_null: status?.frameworks_detected == null,
    performance_runs: runs.length,
    performance_total_ms: totalRunMs,
    performance_total_ms_per_file: totalRunFiles ? Math.round((totalRunMs / totalRunFiles) * 100) / 100 : null,
    circular_dependencies: health?.circular_dependencies == null ? null : str(health.circular_dependencies),
    contract_drift: health?.contract_drift == null ? null : str(health.contract_drift),
    performance_bottlenecks: health?.performance_bottlenecks == null ? null : str(health.performance_bottlenecks),
    last_embed_outcome_dropped: dropped,
    project_meta: meta,
  }
}

function measureComplexity(db: Db): Section {
  const histogram = all(
    db,
    `SELECT complexity, COUNT(*) AS rows FROM brain_symbol WHERE complexity IS NOT NULL
      GROUP BY 1 ORDER BY 1`,
  ).map((r) => ({ complexity: num(r.complexity), rows: num(r.rows) }))
  const total = histogram.reduce((sum, r) => sum + r.rows, 0)
  const le2 = histogram.filter((r) => r.complexity <= 2).reduce((sum, r) => sum + r.rows, 0)

  // G8: symbols whose stored span is implausible (an entire JSON blob as one).
  const oversized = one(
    db,
    `SELECT COUNT(*) AS count, COALESCE(MAX(line_end - line_start), 0) AS max_span
       FROM brain_symbol
      WHERE line_start IS NOT NULL AND line_end IS NOT NULL AND (line_end - line_start) > 5000`,
  )

  // G2/G3: the files that dominate the symbol corpus.
  const topFiles = all(
    db,
    `SELECT f.relative_path AS path, f.language AS language, COUNT(*) AS symbols
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      GROUP BY 1 ORDER BY symbols DESC LIMIT 10`,
  ).map((r) => ({ path: str(r.path), language: str(r.language), symbols: num(r.symbols) }))

  // G9: files that produced no symbols at all.
  const zeroSymbolFiles = scalar(
    db,
    `SELECT COUNT(*) FROM brain_file f WHERE NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id)`,
  )

  return {
    symbols_with_complexity: total,
    complexity_le_2_rows: le2,
    complexity_le_2_percent: pct(le2, total),
    complexity_histogram: histogram.filter((r) => r.complexity <= 10),
    symbols_span_over_5000_lines: num(oversized?.count),
    max_symbol_span_lines: num(oversized?.max_span),
    top_files_by_symbols: topFiles,
    files_with_zero_symbols: zeroSymbolFiles,
  }
}

function measureConfidence(db: Db): Section {
  const relationships = scalar(db, "SELECT COUNT(*) FROM brain_relationship")
  const distribution = all(
    db,
    `SELECT confidence, COUNT(*) AS rows FROM brain_relationship GROUP BY 1 ORDER BY rows DESC`,
  ).map((r) => ({ confidence: num(r.confidence), rows: num(r.rows) }))
  const atOne = distribution.find((r) => r.confidence === 1)?.rows ?? 0
  return {
    relationships,
    confidence_distribution: distribution,
    confidence_at_1_0: atOne,
    confidence_at_1_0_percent: pct(atOne, relationships),
  }
}

function measureNames(db: Db): Section {
  const duplicateQualified = one(
    db,
    `SELECT COUNT(*) AS groups, COALESCE(SUM(c - 1), 0) AS extra_rows
       FROM (SELECT COUNT(*) AS c FROM brain_symbol WHERE qualified_name IS NOT NULL
              GROUP BY qualified_name HAVING COUNT(*) > 1)`,
  )
  const worstQualified = all(
    db,
    `SELECT qualified_name AS value, COUNT(*) AS rows FROM brain_symbol
      WHERE qualified_name IS NOT NULL GROUP BY 1 HAVING COUNT(*) > 1
      ORDER BY rows DESC LIMIT 10`,
  ).map((r) => ({ qualified_name: str(r.value), rows: num(r.rows) }))
  const shortNames = scalar(db, "SELECT COUNT(*) FROM brain_symbol WHERE LENGTH(name) <= 2")
  const worstShort = all(
    db,
    `SELECT name, COUNT(*) AS rows FROM brain_symbol WHERE LENGTH(name) <= 2 GROUP BY 1 ORDER BY rows DESC LIMIT 10`,
  ).map((r) => ({ name: str(r.name), rows: num(r.rows) }))
  return {
    duplicate_qualified_name_groups: num(duplicateQualified?.groups),
    duplicate_qualified_name_extra_rows: num(duplicateQualified?.extra_rows),
    worst_duplicate_qualified_names: worstQualified,
    short_names_total: shortNames,
    worst_short_names: worstShort,
  }
}

/**
 * macro_fixture (J1-J4). Fixture shape, per the ledger: include/util.h defines
 * CHECK -> do_check, include/decoy.h defines CHECK -> other_check, a.c and b.cpp
 * include util.h, d.c includes decoy.h. A correct index binds a.c/b.cpp to
 * util.h:CHECK and only d.c to decoy.h:CHECK.
 *
 * So the measurement is per CALLER: which header did its CHECK() call bind to,
 * at what confidence, with which evidence class. That triplet is what makes J2
 * (a wrong binding stored at confidence 1.0) and J3 (the same wrong binding
 * "certain" for .c and "inferred" for .cpp) reproducible instead of anecdotal.
 */
function measureMacroFixture(db: Db, projectId: string): Section {
  const macros = all(
    db,
    `SELECT s.id, s.name, s.symbol_type, f.relative_path AS file
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.name = 'CHECK' ORDER BY f.relative_path`,
  ).map((r) => ({ id: str(r.id), name: str(r.name), symbol_type: str(r.symbol_type), file: str(r.file) }))

  const edges = all(
    db,
    `SELECT r.id AS edge_id,
            sf.relative_path AS caller_file,
            tf.relative_path AS target_file,
            r.target_symbol_id AS target_symbol_id,
            r.confidence AS confidence,
            json_extract(r.metadata,'$.evidenceClass') AS evidence_class,
            json_extract(r.metadata,'$.bindingBasis') AS binding_basis,
            r.relationship_type AS relationship_type
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file sf ON sf.id = ss.file_id
       LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       LEFT JOIN brain_file tf ON tf.id = ts.file_id
      WHERE r.relationship_type IN ('calls','references')
        AND (ts.name = 'CHECK' OR ts.id IN (${macros.map(() => "?").join(",") || "''"}))
      ORDER BY sf.relative_path`,
    ...macros.map((m) => m.id),
  ).map((r) => ({
    caller_file: str(r.caller_file),
    target_file: str(r.target_file),
    target_symbol_id: str(r.target_symbol_id),
    confidence: r.confidence == null ? null : num(r.confidence),
    evidence_class: r.evidence_class == null ? null : str(r.evidence_class),
    binding_basis: r.binding_basis == null ? null : str(r.binding_basis),
    relationship_type: str(r.relationship_type),
  }))

  const toDecoy = edges.filter((e) => e.target_file.endsWith("include/decoy.h")).length
  const toUtil = edges.filter((e) => e.target_file.endsWith("include/util.h")).length
  // Expected: a.c and b.cpp -> util.h; d.c -> decoy.h.
  const expectedCorrect = edges.filter(
    (e) => (e.caller_file === "a.c" || e.caller_file === "b.cpp") && e.target_file.endsWith("include/util.h"),
  ).length
  const expectedWrong = edges.filter(
    (e) => (e.caller_file === "a.c" || e.caller_file === "b.cpp") && e.target_file.endsWith("include/decoy.h"),
  ).length

  return {
    project_id: projectId,
    check_macro_symbols: macros,
    check_call_edges: edges,
    edges_bound_to_decoy_h: toDecoy,
    edges_bound_to_util_h: toUtil,
    callers_expected_correct: expectedCorrect,
    callers_expected_correct_total: edges.filter((e) => e.caller_file === "a.c" || e.caller_file === "b.cpp").length,
    callers_binding_wrongly_to_decoy: expectedWrong,
    confidence_values: [...new Set(edges.map((e) => e.confidence))].sort((a, b) => (a ?? 0) - (b ?? 0)),
  }
}

// ── main ─────────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  const argv = parseArgv(process.argv.slice(2))
  const dbPath = dbPathFor(argv.projectId)
  if (!existsSync(dbPath)) {
    // A missing index is a loud, declared failure — never an empty report that
    // reads as "everything measured, zero defects".
    process.stderr.write(
      `measure: no index at ${dbPath} for project ${argv.projectId} — run: bb index <project>\n`,
    )
    process.exitCode = 1
    return
  }

  const { db, mode } = openReadOnly(dbPath)
  const report: Record<string, unknown> = {
    schema: SCHEMA,
    generated_at: new Date().toISOString(),
    generated_at_ms: Date.now(),
    project_id: argv.projectId,
    db_path: dbPath,
    db_bytes: statSync(dbPath).size,
    db_wal_bytes: existsSync(`${dbPath}-wal`) ? statSync(`${dbPath}-wal`).size : 0,
    open_mode: mode,
    sections_requested: argv.only ?? "all",
  }

  const run = <T>(name: string, fn: () => T): T | null => {
    if (!shouldRun(argv, name)) return null
    return fn()
  }

  try {
    const counts = run("counts", () => section("counts", () => measureCounts(db)))
    if (counts) report.counts = counts
    const resolution = run("resolution", () => section("resolution", () => measureResolution(db)))
    if (resolution) report.resolution = resolution
    const integrity = run("integrity", () => section("integrity", () => measureIntegrity(db)))
    if (integrity) report.integrity = integrity
    const crossLanguage = run("cross_language", () => section("cross_language", () => measureCrossLanguage(db)))
    if (crossLanguage) report.cross_language = crossLanguage

    if (shouldRun(argv, "fts")) {
      const started = process.hrtime.bigint()
      try {
        const fts = await measureFts(db, argv.projectId, argv)
        const ms = Number((process.hrtime.bigint() - started) / 1000000n)
        durations.fts = ms
        report.fts = { ...fts, _durationMs: ms }
      } catch (error) {
        const ms = Number((process.hrtime.bigint() - started) / 1000000n)
        durations.fts = ms
        const message = (error as Error)?.message ?? String(error)
        failures.push(`fts: ${message}`)
        report.fts = { error: message, _durationMs: ms }
      }
    }

    const scope = run("scope", () => section("scope", () => measureScope(db)))
    if (scope) report.scope = scope
    const semantics = run("semantics", () => section("semantics", () => measureSemantics(db)))
    if (semantics) report.semantics = semantics
    const enrichment = run("enrichment", () => section("enrichment", () => measureEnrichment(db)))
    if (enrichment) report.enrichment = enrichment
    const classification = run("classification", () => section("classification", () => measureClassification(db)))
    if (classification) report.classification = classification
    const errors = run("errors", () => section("errors", () => measureErrors(db)))
    if (errors) report.errors = errors
    const stores = run("stores", () => section("stores", () => measureStores(db)))
    if (stores) report.stores = stores
    const status = run("status", () => section("status", () => measureStatus(db)))
    if (status) report.status = status
    const complexity = run("complexity", () => section("complexity", () => measureComplexity(db)))
    if (complexity) report.complexity = complexity
    const confidence = run("confidence", () => section("confidence", () => measureConfidence(db)))
    if (confidence) report.confidence = confidence
    const names = run("names", () => section("names", () => measureNames(db)))
    if (names) report.names = names

    // The macro fixture is a DIFFERENT project index, so it opens its own handle.
    if (argv.fixtureId && shouldRun(argv, "macro_fixture")) {
      const fixturePath = dbPathFor(argv.fixtureId)
      const started = process.hrtime.bigint()
      if (!existsSync(fixturePath)) {
        report.macro_fixture = { error: `no index at ${fixturePath}`, project_id: argv.fixtureId }
      } else {
        try {
          const fixture = openReadOnly(fixturePath)
          try {
            const body = measureMacroFixture(fixture.db, argv.fixtureId)
            const ms = Number((process.hrtime.bigint() - started) / 1000000n)
            durations.macro_fixture = ms
            report.macro_fixture = { ...body, _durationMs: ms, open_mode: fixture.mode }
          } finally {
            fixture.db.close()
          }
        } catch (error) {
          const ms = Number((process.hrtime.bigint() - started) / 1000000n)
          durations.macro_fixture = ms
          const message = (error as Error)?.message ?? String(error)
          failures.push(`macro_fixture: ${message}`)
          report.macro_fixture = { error: message, _durationMs: ms }
        }
      }
    }
  } finally {
    db.close()
  }

  report.section_durations_ms = durations
  report.section_failures = failures
  report.complete = failures.length === 0

  const json = JSON.stringify(report, null, 2)
  if (argv.out) {
    writeFileSync(path.resolve(argv.out), `${json}\n`)
    if (!argv.quiet) process.stderr.write(`measure: wrote ${path.resolve(argv.out)}\n`)
  }
  process.stdout.write(`${json}\n`)
  if (failures.length > 0 && !argv.quiet) {
    process.stderr.write(`measure: ${failures.length} section(s) recorded an error (report still emitted):\n`)
    for (const failure of failures) process.stderr.write(`  - ${failure}\n`)
  }
}

main().catch((error) => {
  process.stderr.write(`measure: fatal: ${(error as Error)?.stack ?? String(error)}\n`)
  process.exitCode = 1
})
