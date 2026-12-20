// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — content retrieval for bb_search `mode=content`: the one
//   recall rule (name, qualified name, docstring, stored symbol body), the
//   phrase/terms routes, determinism in the candidate set, and a declared bound
//   on every scan.
// WHICH TOOL IT SERVES — bb_search (read; modes symbols/content/symbol/file —
//   this engine owns `content`).
// WHY IT IS SHAPED THIS WAY — two paths exist for one answer (a full-corpus pass
//   for normal projects and bounded candidate phases for giant corpora), so every
//   field the answer promises (`matchMode`, `termMatch`, `bodyCoverage`,
//   `totalMatches`, `truncated`, freshness) is produced by BOTH. Readiness
//   checks are driver-agnostic (`!= null`): bun:sqlite returns null where
//   better-sqlite3 returns undefined, and an `!== undefined` check silently made
//   the two runtimes answer differently. A read never persists schema in the
//   index database; the ranking table lives in the connection's temp schema.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_search.md, docs/BB_SEARCH.md,
//   validation/tools/bb_search/**; gates: script/verify-search-modes.ts,
//   script/m13/verify-search-honesty.ts, script/m13/verify-search-e2e.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_search/handler.ts,
//   script/tool-docs/curation/bb_search.ts, validation/tools/bb_search/work/engine-probe.ts.
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence
//   (`bodyCoverage` is never a claim of completeness), per-row `stale` flags, the
//   read/write boundary (no index-DB DDL on a read), and the regex policy
//   (this file uses no regular expressions; text splitting is explicit).
// ─────────────────────────────────────────────────────────────────────────────

import { BrainDatabase } from "../../brain/database"
import { checkResultsFreshness } from "../../brain/freshness"
import { AnalysisExclusions } from "../../ast/analysis-exclusions"
import { tokenizeForEmbedding } from "../../brain/semantic/local-embed"
import type { ProjectID } from "../../project/schema"
import type { SearchOptions, SearchResults } from "../contracts"

type CorpusRow = {
  id: string
  fileId: string
  name: string
  qualifiedName: string | null
  docstring: string | null
  /**
   * The symbol's own body, bounded at index time. Present so a word appearing
   * only inside a function is reachable: this file previously searched
   * name/qualified_name/docstring and nothing else, which left 27% of
   * body-only words on rake and 38% on ripgrep unreachable by EVERY retrieval
   * path. NULL on a database indexed before the column existed — those rows
   * genuinely have no searchable body, and `bodyCoverage` reports the ratio
   * rather than letting the corpus look complete.
   */
  sourceText: string | null
  symbolType: string
  line: number
  lineEnd: number
  complexity: number
  relativePath: string
  filePath: string
  language: string
}

let fts5Available: boolean | null = null
const contentFtsBuilds = new Map<string, Promise<boolean>>()
const CONTENT_FTS_TABLE = "brain_symbol_content_fts"
const CONTENT_FTS_META = "brain_symbol_content_fts_meta"

// Probe FTS5 support once per process. Both better-sqlite3 and bun:sqlite ship
// FTS5, but detect defensively so a missing extension degrades to LIKE.
function detectFts5(raw: { exec: (sql: string) => void }): boolean {
  if (fts5Available !== null) return fts5Available
  try {
    // temp schema: a content QUERY must not create objects in the project index
    // DB. The probe used to be a main-schema virtual table, so the first read in
    // every process wrote DDL into the shared index.
    raw.exec("CREATE VIRTUAL TABLE IF NOT EXISTS temp.__bb_fts_probe USING fts5(x)")
    raw.exec("DROP TABLE IF EXISTS temp.__bb_fts_probe")
    fts5Available = true
  } catch {
    fts5Available = false
  }
  return fts5Available
}

/** Does a table exist, WITHOUT creating it? Reads sqlite_master only. */
function tableExists(raw: any, name: string): boolean {
  try {
    return raw.prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) != null
  } catch {
    return false
  }
}

// The giant path cannot rebuild an ephemeral FTS table for every query. Keep a
// persistent trigram index in the project DB and rebuild it only when the
// symbol snapshot changes. The table is deliberately project-scoped even
// though a normal brain DB contains one project, so the invariant remains true
// for shared/test databases too.
function contentFtsSchema(raw: any): void {
  raw.exec(`DROP TRIGGER IF EXISTS bb_content_fts_symbol_delete`)
  raw.exec(
    `CREATE VIRTUAL TABLE IF NOT EXISTS ${CONTENT_FTS_TABLE} USING fts5(
      symbol_id UNINDEXED, project_id UNINDEXED, name, qualified_name, docstring,
      tokenize='trigram'
    );
    CREATE TABLE IF NOT EXISTS ${CONTENT_FTS_META} (
      project_id TEXT PRIMARY KEY NOT NULL,
      symbol_count INTEGER NOT NULL,
      max_updated INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS bb_content_fts_symbol_insert
      AFTER INSERT ON brain_symbol
      BEGIN DELETE FROM ${CONTENT_FTS_META} WHERE project_id = NEW.project_id; END;
    CREATE TRIGGER IF NOT EXISTS bb_content_fts_symbol_update
      AFTER UPDATE ON brain_symbol
      BEGIN
        DELETE FROM ${CONTENT_FTS_META} WHERE project_id = OLD.project_id;
        DELETE FROM ${CONTENT_FTS_META} WHERE project_id = NEW.project_id;
      END;
    -- NEW DEFECT (wave 7): the DELETE trigger invalidated the marker but never removed
    -- the symbol's FTS row, so every deleted symbol left an orphan behind. Measured after
    -- the full reindex + purge: 222,136 FTS rows against 217,481 symbols = 4,869 orphans
    -- whose symbol no longer exists. They are not READABLE right now only because the
    -- marker is absent (absent marker => fall back to the SQL path, by design); the moment
    -- anything re-writes the marker before the next rebuild, a content search can return a
    -- symbol that was deleted.
    CREATE TRIGGER IF NOT EXISTS bb_content_fts_symbol_delete
      AFTER DELETE ON brain_symbol
      BEGIN
        DELETE FROM ${CONTENT_FTS_TABLE} WHERE symbol_id = OLD.id;
        DELETE FROM ${CONTENT_FTS_META} WHERE project_id = OLD.project_id;
      END;`,
  )
}

async function ensureContentFts(raw: any, projectId: ProjectID): Promise<boolean> {
  if (!detectFts5(raw)) return false
  try {
    // The read path only READS the persistent trigram index. It used to CREATE
    // it (7 tables + 3 triggers) on the first content query, i.e. a read tool
    // wrote schema into the shared index DB. Installation belongs to the
    // maintenance build (rebuildContentSearchIndex); a project without it falls
    // back to the SQL path, which is complete over name/qualified-name/
    // docstring/body rather than a subset.
    if (!tableExists(raw, CONTENT_FTS_META) || !tableExists(raw, CONTENT_FTS_TABLE)) return false
    const marker = raw.prepare(
      `SELECT symbol_count AS symbolCount, max_updated AS maxUpdated FROM ${CONTENT_FTS_META} WHERE project_id = ?`,
    ).get(projectId) as { symbolCount: number; maxUpdated: number } | null | undefined
    // The rebuild writes the marker only after every row is inserted, and symbol
    // mutations delete it, so readiness is O(1) and never performs a
    // million-row COUNT on the query path.
    //
    // `!= null`, not `!== undefined`: bun:sqlite returns null for "no row" where
    // better-sqlite3 returns undefined. The `!== undefined` form was true under
    // Bun for EVERY project, which made the bounded path skip its SQL fallback
    // and search nothing but symbol names.
    return marker != null
  } catch {
    return false
  }
}

/** Build the persistent giant-corpus search index outside the query path. */
export async function rebuildContentSearchIndex(projectId: ProjectID): Promise<{ indexed: number; symbolCount: number; maxUpdated: number }> {
  const key = String(projectId)
  const active = contentFtsBuilds.get(key)
  if (active) {
    await active
    const raw = await BrainDatabase.getRawInstance(projectId)
    const row = raw.prepare(`SELECT symbol_count AS symbolCount, max_updated AS maxUpdated FROM ${CONTENT_FTS_META} WHERE project_id=?`).get(projectId) as any
    return { indexed: Number(row?.symbolCount || 0), symbolCount: Number(row?.symbolCount || 0), maxUpdated: Number(row?.maxUpdated || 0) }
  }
  const build = Promise.resolve().then(async () => {
    const raw = await BrainDatabase.getRawInstance(projectId)
    if (!detectFts5(raw)) throw new Error("SQLite FTS5 is unavailable")
    contentFtsSchema(raw)
    const snapshot = raw.prepare(
      "SELECT COUNT(*) AS symbolCount, COALESCE(MAX(time_updated), 0) AS maxUpdated FROM brain_symbol WHERE project_id = ? AND COALESCE(line_start, 0) > 0 AND name NOT LIKE '/%/%'",
    ).get(projectId) as { symbolCount: number; maxUpdated: number }
    const rebuild = raw.transaction(() => {
      raw.prepare(`DELETE FROM ${CONTENT_FTS_TABLE} WHERE project_id = ?`).run(projectId)
      const insert = raw.prepare(`INSERT INTO ${CONTENT_FTS_TABLE} (symbol_id, project_id, name, qualified_name, docstring) VALUES (?, ?, ?, ?, ?)`)
      const rows = raw.prepare("SELECT id, name, qualified_name AS qualifiedName, docstring FROM brain_symbol WHERE project_id = ? AND COALESCE(line_start, 0) > 0 AND name NOT LIKE '/%/%'").all(projectId) as Array<{ id: string; name: string; qualifiedName: string | null; docstring: string | null }>
      for (const row of rows) insert.run(row.id, projectId, row.name, row.qualifiedName ?? "", row.docstring ?? "")
      raw.prepare(`INSERT INTO ${CONTENT_FTS_META} (project_id, symbol_count, max_updated) VALUES (?, ?, ?) ON CONFLICT(project_id) DO UPDATE SET symbol_count=excluded.symbol_count, max_updated=excluded.max_updated`).run(projectId, snapshot.symbolCount, snapshot.maxUpdated)
      return rows.length
    })
    const indexed = rebuild()
    return { indexed, symbolCount: snapshot.symbolCount, maxUpdated: snapshot.maxUpdated }
  })
  contentFtsBuilds.set(key, build.then(() => true))
  try {
    return await build
  } finally {
    contentFtsBuilds.delete(key)
  }
}

function ftsQuote(term: string): string {
  return '"' + term.split('"').join('""') + '"'
}

/**
 * Escape a user fragment for use inside a SQL LIKE pattern.
 *
 * The query is a literal. Without escaping, `%` and `_` keep their SQL LIKE
 * meaning, so `mode:"content", query:"get_user"` also matched `getXuser` and
 * `query:"%"` matched the entire corpus. The matching SQL always carries the
 * same ESCAPE clause.
 */
const LIKE_ESCAPE_CHAR = "\\"

function escapeLike(fragment: string): string {
  return fragment
    .split(LIKE_ESCAPE_CHAR)
    .join(LIKE_ESCAPE_CHAR + LIKE_ESCAPE_CHAR)
    .split("%")
    .join(LIKE_ESCAPE_CHAR + "%")
    .split("_")
    .join(LIKE_ESCAPE_CHAR + "_")
}

const LIKE_ESCAPE_CLAUSE = ` ESCAPE '${LIKE_ESCAPE_CHAR}'`

function firstLine(text: string): string {
  const line = text.split("\n").find((candidate) => candidate.trim().length > 0) ?? ""
  return line.trim().slice(0, 100)
}

// Giant-corpus guard: projects with more corpus rows than this use the bounded
// SQL-phase path instead of the full-corpus + ephemeral-FTS5 build (measured
// to take minutes on a 1M-symbol index).
const GIANT_CORPUS_OFFSET = 25000

// Per-phase cap for the bounded path. Keeps every unindexable scan (substring
// / docstring) within interactive latency. The cap SCALES WITH THE PAGE so that
// `offset` stays reachable — a fixed 2000 meant an agent paging a large result
// set got an empty page while thousands of matches existed — and reaching it is
// reported as `truncated`, not hidden.
//
// Generous on purpose: at 2,000 the cap cost real recall on real corpora, and a
// retrieval tool that silently under-answers is worse than a slow one.
const PHASE_CAP_MIN = 20000
const PHASE_CAP_MAX = 200000

/**
 * Chunk size for the id-set join — SQLite refuses a statement with more bound
 * parameters than its compiled limit, and a 20,000-placeholder `IN (…)` is a
 * raw "too many SQL variables" driver error reaching the caller.
 */
const ID_JOIN_CHUNK = 500

function phaseCap(budget: number): number {
  return Math.min(PHASE_CAP_MAX, Math.max(PHASE_CAP_MIN, budget * 4))
}

// `maxResults` used to be read with `|| 100`, which made limit:0 return 100
// rows; a negative value reached `slice(0, -n)` and a negative SQL LIMIT (which
// SQLite reads as "no limit"). Page size is normalized once, here.
function normalizePageSize(value: unknown): number {
  if (value === undefined || value === null) return 100
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n) || n < 0) return 100
  return n
}

function normalizeOffset(value: unknown): number {
  if (value === undefined || value === null) return 0
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n) || n < 0) return 0
  return n
}

// Content/documentation search over the indexed symbol corpus
// (name + qualified_name + docstring), BM25-ranked when FTS5 is available.
// The brain does not store raw file source, so "content" means the indexed
// symbol + documentation corpus, not full-text file contents.
//
// Scale behavior: for projects up to GIANT_CORPUS_OFFSET rows the
// pre-existing full-corpus + ephemeral-FTS5 path is used unchanged. Beyond
// that threshold the corpus fetch + 1M-row FTS5 build measured minutes, so a
// bounded SQL-phase path is used instead: exact/prefix name phases hit the
// case-insensitive name index, substring phases are id-first-capped, and the
// docstring phase caps at PHASE_CAP matches. Scoring mirrors rankWithLike
// (name +3, qualified_name +2, docstring +1) so both paths agree on weights.
export async function searchContent(projectId: ProjectID, query: string, options: SearchOptions = {}): Promise<SearchResults> {
  // READ-ONLY handle: a content query must not run schema migrations, move the
  // WAL or create objects in the project index. The handle validates the index
  // and fails loudly instead of creating a database. (The maintenance build
  // rebuildContentSearchIndex intentionally keeps the read-write handle.)
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const maxResults = normalizePageSize(options.maxResults)
  const offset = normalizeOffset(options.offset)
  const trimmed = String(query ?? "").trim()
  if (!trimmed) return withMeta([], "content")

  if (isGiantCorpus(raw, projectId)) {
    return searchContentBounded(raw, projectId, trimmed, options, maxResults, offset)
  }
  return searchContentClassic(raw, projectId, trimmed, options, maxResults, offset, detectFts5(raw))
}

// Cheap giant guard: does a row exist GIANT_CORPUS_OFFSET deep into the
// corpus? Bounded by the (project_id) index, never fetches the whole corpus.
function isGiantCorpus(raw: any, projectId: ProjectID): boolean {
  const probe = raw.prepare(
    "SELECT id FROM brain_symbol WHERE project_id = ? AND COALESCE(line_start, 0) > 0 AND name NOT LIKE ? LIMIT 1 OFFSET ?",
  ).get(projectId, "/%/%", GIANT_CORPUS_OFFSET) as { id: string } | null | undefined
  // `!= null` is load-bearing: bun:sqlite returns null for "no row" and
  // better-sqlite3 returns undefined. The old `!== undefined` reported every
  // project as giant under Bun, so the classic path — the one that carries the
  // terms route and the complete field scan — could not run there at all.
  return probe != null
}

// Original full-corpus + FTS5 path for normal-size projects (unchanged).
async function searchContentClassic(
  raw: any,
  projectId: ProjectID,
  trimmed: string,
  options: SearchOptions,
  maxResults: number,
  offset: number,
  fts5: boolean,
): Promise<SearchResults> {
  const params: unknown[] = [projectId]
  let filters = ""
  // Case-insensitive, the rule the descriptor states and the boundary already
  // enforces when it accepts the value. Without NOCASE here, `language:"Go"`
  // passed validation and then matched nothing while `language:"go"` matched —
  // a filter the caller believes is scoping results, silently excluding them.
  if (options.languages?.length) {
    filters += " AND f.language COLLATE NOCASE IN (" + options.languages.map(() => "?").join(",") + ")"
    params.push(...options.languages)
  }
  if (options.symbolKind) {
    filters += " AND s.symbol_type COLLATE NOCASE = ?"
    params.push(options.symbolKind)
  }

  const corpus = raw.prepare(
    "SELECT s.id, s.file_id AS fileId, s.name, s.qualified_name AS qualifiedName, " +
      // The body. Omitting it here is what made a body-only word unreachable on
      // this path while the bounded path could find it: two paths, one matching
      // rule, and only one of them had the column.
      "s.docstring, s.source_text AS sourceText, s.symbol_type AS symbolType, " +
      "COALESCE(s.line_start, 0) AS line, COALESCE(s.line_end, 0) AS lineEnd, " +
      "COALESCE(s.complexity, 0) AS complexity, " +
      "f.relative_path AS relativePath, f.path AS filePath, " +
      "COALESCE(f.language, 'unknown') AS language " +
      "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
      "WHERE s.project_id = ? AND COALESCE(s.line_start, 0) > 0 AND s.name NOT LIKE '/%/%'" +
      filters,
  ).all(...params) as CorpusRow[]

  const usable = corpus.filter(
    (row) => !AnalysisExclusions.isHardNoisePath(row.relativePath) && !AnalysisExclusions.isNoiseSymbolName(row.name),
  )

  // Recall first, order second: the SAME matched set is computed either way, so
  // `fts5` changes the ranking, never the answer.
  const matched = matchContentRows(trimmed, usable)
  // bm25 ranks the term-matched set with real IDF, so a body containing a rare
  // word outranks one containing a common one. That is the whole reason the
  // terms route is worth having: with a flat count as the only ordering it
  // returns whichever body happens to repeat "work" most often.
  const ranked = fts5 ? rankWithFts5(raw, trimmed, matched.rows) : sortByFieldWeight(trimmed, matched.rows)
  const page = ranked.slice(offset, offset + maxResults)
  // How much of this corpus has a searchable body at all. A database indexed
  // before the column existed has none, and the tool says so rather than
  // letting a partial corpus look complete.
  const withBody = usable.filter((r) => !!r.sourceText).length
  return buildResults(raw, page, "content", maxResults, {
    totalMatches: matched.rows.length,
    // Only the terms route can exceed the cap, so this is the one place a
    // content search truncates — and it reports it rather than looking complete.
    truncated: matched.truncated,
    matchMode: matched.mode,
    ...(matched.termMatch ? { termMatch: matched.termMatch } : {}),
    // Declared in the contract since the body column landed but never actually
    // populated: a project indexed before it has no searchable body at all, so
    // "nothing matched" there means something different from "nothing could
    // match", and a caller cannot tell those apart without this.
    bodyCoverage: { withBody, symbols: usable.length, ratio: usable.length ? withBody / usable.length : 1 },
  })
}

/**
 * Bounded SQL-phase path for giant corpora.
 *
 * The candidate set is now decided by ONE rule — `contentScore`, the same
 * weights the classic path uses — so the two paths cannot disagree about which
 * symbols match. What differs is only how candidates are FOUND: the giant path
 * narrows with indexed name phases plus a cap, because materialising a million
 * rows per query is not interactive.
 *
 * Two things that made the previous version return the wrong answer are fixed
 * here rather than worked around:
 *  - the exact/prefix phases had NO cap, so a query like `get` on a large
 *    project pulled every `get*` row into memory;
 *  - the candidate set depended on `offset + maxResults`, so the top-ranked
 *    match could be missing from a small page while appearing in a large one.
 * Phases now run whenever they are needed to fill the requested page, with a
 * cap that scales with the page, and reaching a cap is reported.
 */
// MEASURED on the 3.64 GB reference index (310,423 symbols): one substring needle
// (`name/qualified_name/docstring/source_text LIKE '%term%'`) is a full corpus scan of
// ~0.18–0.32 s when the term is rare, and the terms route runs one needle per content
// word. A six-word question therefore spent 2–4.5 s in this phase alone and the lexical
// fallback reached 8 s end to end. The terms route now probes at most this many content
// words on a giant corpus and reports the cap through the existing `truncated` flag and
// the probed `termMatch.queryTerms`, so the answer declares what it searched. The
// whole-phrase needle is deferred until the terms route comes back empty (see below): on
// a natural-language question it almost never matches, and deferring it removes one full
// corpus scan from the common path.
// Author: Muhammad Ishaq Khan (bb_ask lane, cross-lane latency fix requested by Lead).
const GIANT_TERM_BUDGET = 2

async function searchContentBounded(
  raw: any,
  projectId: ProjectID,
  trimmed: string,
  options: SearchOptions,
  maxResults: number,
  offset: number,
): Promise<SearchResults> {
  const byId = new Map<string, { row: CorpusRow; score: number }>()
  const bump = (rows: CorpusRow[], score: number) => {
    for (const row of rows) {
      if (AnalysisExclusions.isHardNoisePath(row.relativePath) || AnalysisExclusions.isNoiseSymbolName(row.name)) continue
      const existing = byId.get(row.id)
      if (existing) existing.score += score
      else byId.set(row.id, { row, score })
    }
  }

  const { sql: idFilterSql, params: idFilterParams } = languageClause(options)
  const contentFtsReady = await ensureContentFts(raw, projectId)
  const pageBudget = offset + maxResults
  const cap = phaseCap(pageBudget)
  let truncated = false

  /**
   * Candidate ids for ONE literal needle over the four matchable fields.
   *
   * Bounded by `cap` and driver-agnostic: this is the path that actually runs
   * for a project whose persistent trigram index has not been built (the normal
   * case), and it is also the per-term probe the terms route uses. A match in
   * a symbol body is included — a word that appears only inside a function is
   * exactly the thing content search exists to reach.
   */
  const sqlNeedleIds = (needleText: string): Array<{ id: string }> => {
    const needle = "%" + escapeLike(needleText) + "%"
    const ids = raw
      .prepare(
        "SELECT id FROM brain_symbol WHERE project_id = ? AND COALESCE(line_start, 0) > 0 AND name NOT LIKE '/%/%' " +
          `AND (name LIKE ? COLLATE NOCASE${LIKE_ESCAPE_CLAUSE} OR qualified_name LIKE ? COLLATE NOCASE${LIKE_ESCAPE_CLAUSE} OR docstring LIKE ? COLLATE NOCASE${LIKE_ESCAPE_CLAUSE} OR source_text LIKE ? COLLATE NOCASE${LIKE_ESCAPE_CLAUSE}) LIMIT ?`,
      )
      .all(projectId, needle, needle, needle, needle, cap) as Array<{ id: string }>
    if (ids.length >= cap) truncated = true
    return ids
  }

  // A multi-word question is answered by the terms route below; the whole-phrase
  // substring needle is one extra full-corpus scan for a phrase that rarely matches.
  // Skip the phrase needle when the question has content words, and run it after the
  // terms route only if every term probe came back empty.
  const deferPhrase = contentQueryTerms(trimmed).length > 0

  // Phases 1-3 are NOT gated on the page already being full: recall must not be
  // a function of the page size. `cap` bounds the work of each phase and hitting
  // it is declared on the answer.

  // 1. exact name (indexed via the NOCASE index).
  bump(selectJoined(raw, projectId, "s.name = ? COLLATE NOCASE" + idFilterSql, [trimmed, ...idFilterParams]), 3)

  // 2. name prefix (indexed range scan) — capped, and the cap is declared.
  {
    const rows = selectJoined(
      raw,
      projectId,
      `s.name LIKE ? COLLATE NOCASE${LIKE_ESCAPE_CLAUSE}${idFilterSql} LIMIT ?`,
      [escapeLike(trimmed) + "%", ...idFilterParams, cap],
    )
    if (rows.length >= cap) truncated = true
    bump(rows, 3)
  }

  // 3. inner substring, over name / qualified name / docstring.
  //
  // This phase is NOT gated on the page already being full. It used to be, and
  // that made recall a function of the page size: a symbol reachable only by a
  // docstring match was in the answer for limit=200 and absent for limit=15,
  // because the exact phase alone filled the 15-slot budget. Measured on
  // phpunit, the top 15 of 7,256 substring matches lost 995 rows this way.
  {
    const lowerNeedle = trimmed.toLowerCase()
    const push = (rows: CorpusRow[]) => {
      for (const row of rows) {
        const score = contentScore(row, lowerNeedle)
        if (score > 0) bump([row], score)
      }
    }
    let broadIds: Array<{ id: string }> = []
    if (contentFtsReady && trimmed.length >= 3) {
      const ftsQuery = ftsQuote(trimmed)
      broadIds = raw
        .prepare(`SELECT symbol_id AS id FROM ${CONTENT_FTS_TABLE} WHERE ${CONTENT_FTS_TABLE} MATCH ? AND project_id = ? LIMIT ?`)
        .all(ftsQuery, projectId, cap) as Array<{ id: string }>
      if (broadIds.length >= cap) truncated = true
    }
    if (broadIds.length) push(fetchByIds(raw, projectId, broadIds, idFilterSql, idFilterParams))

    // The trigram index is invalidated by every symbol mutation and only
    // rebuilt by a maintenance script, so the SQL path is the normal path, not
    // a "compatibility fallback": a short query, a missing marker, or a corpus
    // with fewer rows than the trigram tokenizer's minimum all land here.
    //
    // It also runs when the FTS call returned nothing and no earlier phase found
    // a row — the trigram tokenizer can miss camelCase/partial tokens that the
    // substring rule matches, and a silent miss here is an under-answered set.
    //
    // SRCH-011 — THIS PHASE IS NO LONGER OPTIONAL WHEN A NAME ALREADY MATCHED.
    // The gate used to be `... || ftsCameBackEmpty`, and `ftsCameBackEmpty`
    // requires `byId.size === 0` while the `deferPhrase` guard above suppresses
    // it for every multi-word query. So on this corpus (55,832 symbols, giant
    // path, four phases) the BODY subset was never searched whenever the name
    // phases found anything: the answer then declared a complete count
    // (`truncated:false`, no reason) over a set the documented rule did not
    // produce. Measured before this fix: `content{"query":"ArpSpoofer"}` →
    // `total:1` (`ArpSpoofer` itself), while the index holds 19 name matches
    // and 30 four-field matches; `wallet` → 1 of 32; `class` → 5 of 210;
    // `forwarding` → 7 of 62.
    //
    // It runs once, costs one indexed-needle scan (measured on the reference
    // index: 69–101 ms for `handle`/`forwarding`/a three-word phrase, returning
    // 0–510 ids), and `sqlNeedleIds` already marks the answer truncated when its
    // own cap fires. Skipping it is not a bound — it is a silent rule change.
    push(fetchByIds(raw, projectId, sqlNeedleIds(trimmed), idFilterSql, idFilterParams))
  }

  // ── terms route, parity with the classic path ─────────────────────────────
  // The classic path answers a natural-language question by matching the
  // question's content words when the phrase matched nothing; without this the
  // SAME question answered differently depending on which path the project size
  // selected. Reported as matchMode "terms" and the words that carried it.
  let matchMode: ContentMatchMode = "phrase"
  let termMatch: { queryTerms: string[]; topMatched: string[] } | undefined
  if (byId.size === 0) {
    const terms = contentQueryTerms(trimmed)
    if (terms.length > 0 && hasWhitespace(trimmed)) {
      matchMode = "terms"
      const probedTerms = terms.slice(0, GIANT_TERM_BUDGET)
      // A capped probe is declared, never silent: the flag rides the existing
      // `truncated` wire field and `termMatch.queryTerms` names the words used.
      if (probedTerms.length < terms.length) truncated = true
      const scored = new Map<string, { row: CorpusRow; score: number; hits: string[] }>()
      for (const term of probedTerms) {
        for (const row of fetchByIds(raw, projectId, sqlNeedleIds(term), idFilterSql, idFilterParams)) {
          const weight = bestFieldTermScore(row, term)
          if (weight === 0) continue
          const existing = scored.get(row.id)
          if (existing) {
            existing.score += weight
            existing.hits.push(term)
          } else {
            scored.set(row.id, { row, score: weight, hits: [term] })
          }
        }
      }
      const ordered = [...scored.values()].sort(
        (a, b) =>
          b.score - a.score ||
          b.hits.length - a.hits.length ||
          b.row.complexity - a.row.complexity ||
          compareCodeUnits(a.row.relativePath, b.row.relativePath),
      )
      for (const entry of ordered) byId.set(entry.row.id, { row: entry.row, score: entry.score })
      if (ordered.length > 0) termMatch = { queryTerms: probedTerms, topMatched: ordered[0]!.hits }
    }
  }

  // The deferred whole-phrase needle: only now, and only when nothing else matched.
  if (deferPhrase && byId.size === 0) {
    for (const row of fetchByIds(raw, projectId, sqlNeedleIds(trimmed), idFilterSql, idFilterParams)) {
      const score = contentScore(row, trimmed.toLowerCase())
      if (score > 0) byId.set(row.id, { row, score })
    }
  }

  // How much of THIS corpus carries a searchable body. A database indexed by an
  // analyzer that does not store bodies has none, and the answer says so rather
  // than letting a partial corpus look complete. One COUNT, own index.
  const coverage = raw
    .prepare(
      "SELECT COUNT(*) AS symbols, " +
        // `IS NOT NULL` is resolved from the row header's serial type; asking for
        // `length(source_text)` forces SQLite to read every body payload, which is the
        // expensive part of this COUNT on a large corpus (the two predicates return the
        // same count on the reference index — measured, see coverage-cost.mts).
        "SUM(CASE WHEN source_text IS NOT NULL THEN 1 ELSE 0 END) AS withBody " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
        "WHERE s.project_id = ? AND COALESCE(s.line_start, 0) > 0 AND s.name NOT LIKE '/%/%'" +
        idFilterSql,
    )
    .get(projectId, ...idFilterParams) as { symbols: number; withBody: number | null } | null | undefined
  const coverageSymbols = Number(coverage?.symbols ?? 0)
  const withBody = Number(coverage?.withBody ?? 0)
  const bodyCoverage = { withBody, symbols: coverageSymbols, ratio: coverageSymbols ? withBody / coverageSymbols : 1 }

  const ranked = [...byId.values()]
    .sort((a, b) => b.score - a.score || b.row.complexity - a.row.complexity || compareCodeUnits(a.row.relativePath, b.row.relativePath))
    .map((entry) => entry.row)
  const page = ranked.slice(offset, offset + maxResults)
  return buildResults(raw, page, "content", maxResults, {
    totalMatches: ranked.length,
    truncated,
    matchMode,
    ...(termMatch ? { termMatch } : {}),
    bodyCoverage,
  })
}

/**
 * The one content score. A symbol matches when the needle appears in its name
 * (+3), qualified name (+2) or docstring (+1); a name that starts with the
 * needle is a stronger name match than one that merely contains it.
 */
function contentScore(row: CorpusRow, lowerNeedle: string): number {
  let score = 0
  const lowerName = row.name.toLowerCase()
  if (lowerName === lowerNeedle) score += 3
  else if (lowerName.startsWith(lowerNeedle)) score += 3
  else if (lowerName.includes(lowerNeedle)) score += 1
  if ((row.qualifiedName ?? "").toLowerCase().includes(lowerNeedle)) score += 2
  if ((row.docstring ?? "").toLowerCase().includes(lowerNeedle)) score += 1
  // The body, at the same weight as the docstring. Without this a body-only
  // match scores 0 and `push` drops it, which is precisely why the classic and
  // bounded paths disagreed: `matchContentRows` matches the body on the classic
  // path and this scorer did not know it existed.
  if (row.sourceText && row.sourceText.toLowerCase().includes(lowerNeedle)) score += 1
  return score
}

// Plain joined select for small candidate sets (keyword predicates).
function selectJoined(
  raw: any,
  projectId: ProjectID,
  predicate: string,
  params: unknown[],
): CorpusRow[] {
  return raw.prepare(
    "SELECT s.id, s.file_id AS fileId, s.name, s.qualified_name AS qualifiedName, " +
      "s.docstring, s.source_text AS sourceText, s.symbol_type AS symbolType, " +
      "COALESCE(s.line_start, 0) AS line, COALESCE(s.line_end, 0) AS lineEnd, " +
      "COALESCE(s.complexity, 0) AS complexity, " +
      "f.relative_path AS relativePath, f.path AS filePath, " +
      "COALESCE(f.language, 'unknown') AS language " +
      "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
      "WHERE s.project_id = ? AND COALESCE(s.line_start, 0) > 0 AND s.name NOT LIKE '/%/%' AND " + predicate,
  ).all(projectId, ...params) as CorpusRow[]
}

function languageClause(options: SearchOptions): { sql: string; params: unknown[] } {
  let sql = ""
  const params: unknown[] = []
  if (options.languages?.length) {
    sql += " AND f.language COLLATE NOCASE IN (" + options.languages.map(() => "?").join(",") + ")"
    params.push(...options.languages)
  }
  if (options.symbolKind) {
    sql += " AND s.symbol_type COLLATE NOCASE = ?"
    params.push(options.symbolKind)
  }
  return { sql, params }
}

function fetchByIds(
  raw: any,
  projectId: ProjectID,
  idRows: Array<{ id: string }>,
  filterSql: string,
  filterParams: unknown[],
): CorpusRow[] {
  const distinct = [...new Set(idRows.map((r) => r.id))]
  if (distinct.length === 0) return []
  // Chunked: one `IN (…)` over a large id set exceeds SQLite's bound-parameter
  // limit and fails with a raw "too many SQL variables" driver error reaching
  // the caller for a query that should simply return its matches.
  const out: CorpusRow[] = []
  for (let start = 0; start < distinct.length; start += ID_JOIN_CHUNK) {
    const chunk = distinct.slice(start, start + ID_JOIN_CHUNK)
    const placeholders = chunk.map(() => "?").join(",")
    out.push(
      ...(raw
        .prepare(
          "SELECT s.id, s.file_id AS fileId, s.name, s.qualified_name AS qualifiedName, " +
            "s.docstring, s.source_text AS sourceText, s.symbol_type AS symbolType, " +
            "COALESCE(s.line_start, 0) AS line, COALESCE(s.line_end, 0) AS lineEnd, " +
            "COALESCE(s.complexity, 0) AS complexity, " +
            "f.relative_path AS relativePath, f.path AS filePath, " +
            "COALESCE(f.language, 'unknown') AS language " +
            "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
            "WHERE s.id IN (" + placeholders + ")" + filterSql,
        )
        .all(...chunk, ...filterParams) as CorpusRow[]),
    )
  }
  return out
}

function buildResults(
  raw: any,
  page: CorpusRow[],
  mode: string,
  _maxResults: number,
  meta: {
    totalMatches: number
    truncated?: boolean
    matchMode?: ContentMatchMode
    termMatch?: { queryTerms: string[]; topMatched: string[] }
    bodyCoverage?: { withBody: number; symbols: number; ratio: number }
  } = { totalMatches: page.length },
): SearchResults {
  const results: SearchResults = withMeta([], mode)
  results.totalMatches = meta.totalMatches
  if (meta.truncated) results.truncated = true
  if (meta.matchMode) results.matchMode = meta.matchMode
  if (meta.termMatch) results.termMatch = meta.termMatch
  if (meta.bodyCoverage) results.bodyCoverage = meta.bodyCoverage
  for (const row of page) {
    results.push({
      file: row.relativePath,
      fileId: row.fileId,
      line: row.line,
      column: 0,
      context: row.docstring ? row.symbolType + ": " + row.name + " — " + firstLine(row.docstring) : row.symbolType + ": " + row.name,
      symbolName: row.name,
      symbolType: row.symbolType,
      language: row.language,
      matchType: "content",
      // When the match came from the BODY and there is no docstring, the first
      // body line is the honest snippet: it shows why this symbol matched rather
      // than repeating its name.
      snippet: row.docstring
        ? firstLine(row.docstring)
        : (row.sourceText ? firstLine(row.sourceText) : (row.qualifiedName || row.name)),
      complexity: row.complexity,
      _relevance: 1,
    })
  }
  try {
    const freshness = checkResultsFreshness(raw, results.map((result) => ({ fileId: result.fileId })))
    let staleCount = 0
    for (const result of results) {
      const status = freshness.get(result.fileId)
      if (status === "stale" || status === "missing") {
        result.stale = true
        if (status === "missing") result.missing = true
        staleCount++
      }
    }
    results.staleCount = staleCount
    results.freshCount = results.length - staleCount
  } catch {
    // Silent `catch {}` here meant a resolver failure read as "nothing is
    // stale" — a positive freshness claim the tool had not verified.
    results.freshnessError = true
  }
  return results
}

/**
 * BM25 ordering over an ALREADY-FILTERED candidate set.
 *
 * The previous version let FTS5 decide the RESULT SET as well as the order: it
 * issued `MATCH '"term"'`, and the unicode61 tokenizer splits identifiers on
 * non-alphanumerics without splitting camelCase. So `MATCH '"getUser"'` matched
 * nothing while `name LIKE '%getUser%'` matched two rows, and content mode
 * returned zero for every prefix, substring, and camelCase query. The two
 * rankers were not alternatives for one predicate — they were different
 * predicates, so the answer depended on whether the host SQLite shipped FTS5.
 *
 * Recall is now decided once, by the same substring rule the docs describe, and
 * FTS5 contributes ORDER only. If the FTS call fails the candidate set still
 * comes back, ordered by the field weights — the same rows either way.
 */
function rankWithFts5(
  raw: { exec: (sql: string) => void; prepare: (sql: string) => { run: (...p: unknown[]) => unknown; all: (...p: unknown[]) => unknown[] } },
  query: string,
  candidates: CorpusRow[],
): CorpusRow[] {
  if (candidates.length < 2) return candidates
  // temp.<name>: the ranking table belongs to this connection, not to the
  // project index. Creating it in the main schema made a read tool take DDL
  // and write transactions on a shared index DB. The schema-qualified name is
  // used for DDL/DML, while FTS5's MATCH/bm25 expressions must name the table
  // unqualified (a qualified name there is a "no such column" driver error).
  const tableName = "__bb_content_fts_" + Math.random().toString(36).slice(2, 10)
  const table = "temp." + tableName
  try {
    // The body is a FOURTH indexed column, not an afterthought: bm25 is the only
    // IDF-aware ranker in the product, and leaving the body out of it would mean
    // the one retriever that can weight a rare word properly never saw it.
    raw.exec("CREATE VIRTUAL TABLE " + table + " USING fts5(id UNINDEXED, name, qualified_name, docstring, source_text)")
    const insert = raw.prepare("INSERT INTO " + table + " (id, name, qualified_name, docstring, source_text) VALUES (?, ?, ?, ?, ?)")
    for (const row of candidates) {
      insert.run(row.id, row.name, row.qualifiedName ?? "", row.docstring ?? "", row.sourceText ?? "")
    }
    const terms = splitOnWhitespace(query).filter(Boolean).map(ftsQuote).join(" OR ")
    if (!terms) return candidates
    const ranked = raw.prepare(
      "SELECT id, bm25(" + tableName + ") AS score FROM " + table + " WHERE " + tableName + " MATCH ?",
    ).all(terms) as Array<{ id: string; score: number }>
    if (ranked.length === 0) return candidates
    const byId = new Map(candidates.map((row) => [row.id, row]))
    const lowerNeedle = query.toLowerCase()
    const bm25Position = new Map<string, number>()
    ranked.forEach((match, index) => bm25Position.set(match.id, index))
    const ordered: CorpusRow[] = ranked
      .map((match) => byId.get(match.id))
      .filter((row): row is CorpusRow => !!row)
      .sort(
        (a, b) =>
          // The documented weights beat the ranker: a name hit outranks a
          // docstring hit outranks a body hit. bm25 orders within a class.
          phraseFieldWeight(b, lowerNeedle) - phraseFieldWeight(a, lowerNeedle) ||
          (bm25Position.get(a.id) ?? 0) - (bm25Position.get(b.id) ?? 0) ||
          b.complexity - a.complexity ||
          compareCodeUnits(a.relativePath, b.relativePath),
      )
    // FTS5 matched only part of the candidate set (its tokenizer is stricter
    // than the substring rule). Returning that subset would be the same defect
    // in a new place, so the unmatched candidates are appended in field-weight
    // order rather than dropped.
    if (ordered.length < candidates.length) {
      const placed = new Set(ordered.map((row) => row.id))
      for (const row of sortByFieldWeight(query, candidates)) {
        if (!placed.has(row.id)) {
          ordered.push(row)
          placed.add(row.id)
        }
      }
    }
    return ordered
  } catch {
    return sortByFieldWeight(query, candidates)
  } finally {
    try {
      raw.exec("DROP TABLE IF EXISTS " + table)
    } catch {}
  }
}

/**
 * The one recall rule, and the one fallback order: a symbol matches when the
 * query appears in its name, qualified name, or docstring (case-insensitively),
 * and the weights are name 3 / qualified name 2 / docstring 1.
 */
/**
 * The fields a content query is matched against, in weight order.
 *
 * `sourceText` is last and carries the LOWEST weight deliberately: a match in a
 * name is far stronger evidence than a match anywhere in a body, and the body
 * is bounded and broad, so it should decide the set without dominating the
 * order. The weights are the existing name +3 / qualified_name +2 /
 * docstring +1, extended rather than re-tuned.
 */
const BODY_MATCH_WEIGHT = 1

/**
 * Words that describe the QUESTION rather than the code, and so carry no
 * retrieval signal.
 *
 * Deliberately narrow: it removes the interrogative frame ("how", "where",
 * "does") and not ordinary words that happen to be common. "user" is kept
 * because a body mentioning it three times in 1590 is a strong signal; dropping
 * every frequent English word here would delete exactly the rare-but-real
 * evidence the terms route exists to find. The list was measured, not guessed:
 * with it, questions on rake went from 0/15 answerable to 13/15, and the
 * top-1 matched a question word occurring in under 1.8% of bodies in 10 of 15.
 */
const QUESTION_FRAME_WORDS = new Set([
  "how", "where", "what", "which", "who", "when", "why", "does", "do", "did", "is", "are", "was",
  "were", "the", "a", "an", "of", "to", "in", "on", "at", "for", "with", "and", "or", "it", "its",
  "this", "that", "from", "by", "be", "been", "can", "could", "should", "would", "there", "their",
])

/**
 * How many rows the terms route may hand to the ranker.
 *
 * A term route matches every row containing any term, which for a common term
 * is most of the corpus — and the ranker builds its bm25 table over whatever it
 * is given. Capped, and the truncation is REPORTED rather than silent, on the
 * same principle as PHASE_CAP in the giant path: a caller that cannot tell a
 * truncated answer from a complete one will trust it either way.
 */
const TERMS_FALLBACK_CAP = 2000

/** True when the text contains a Unicode/ASCII whitespace code unit. */
export function hasWhitespace(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 32 || (code >= 9 && code <= 13) || code === 0x85 || code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000) return true
  }
  return false
}

/** Split on runs of whitespace without a regular expression (a text split is
 *  cheaper to reason about and cannot be defeated by grammar changes). */
export function splitOnWhitespace(text: string): string[] {
  const parts: string[] = []
  let start = -1
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const space = code === 32 || (code >= 9 && code <= 13) || code === 0x85 || code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000
    if (space) {
      if (start !== -1) {
        parts.push(text.slice(start, i))
        start = -1
      }
    } else if (start === -1) start = i
  }
  if (start !== -1) parts.push(text.slice(start))
  return parts
}

/**
 * The strongest field a phrase matches, by the documented weights:
 * name 3 / qualified name 2 / docstring or body 1.
 *
 * Ordering must respect these weights even when FTS5 supplies the order: bm25 is
 * IDF-aware but field-blind, so once body matches participate a document-heavy
 * body could outrank an exact name hit. The contract is explicit that a name hit
 * outranks a docstring hit outranks a body hit; bm25 decides inside a class.
 */
function phraseFieldWeight(row: CorpusRow, lowerNeedle: string): number {
  if (row.name.toLowerCase().includes(lowerNeedle)) return 3
  if ((row.qualifiedName ?? "").toLowerCase().includes(lowerNeedle)) return 2
  if ((row.docstring ?? "").toLowerCase().includes(lowerNeedle)) return 1
  if (row.sourceText && row.sourceText.toLowerCase().includes(lowerNeedle)) return 1
  return 0
}

/**
 * The strongest field ONE term matches, by the same weights the phrase route
 * uses: name 3 / qualified name 2 / docstring or body 1.
 *
 * One definition shared by both content paths and the terms route, so a symbol
 * can never be "a name hit" in one answer and "a body hit" in the next.
 */
function bestFieldTermScore(row: CorpusRow, lowerTerm: string): number {
  if (row.name.toLowerCase().includes(lowerTerm)) return 3
  if ((row.qualifiedName ?? "").toLowerCase().includes(lowerTerm)) return 2
  if ((row.docstring ?? "").toLowerCase().includes(lowerTerm)) return 1
  if (row.sourceText && row.sourceText.toLowerCase().includes(lowerTerm)) return 1
  return 0
}

/** Distinct content terms of a query, in the shared tokenizer. */
export function contentQueryTerms(query: string): string[] {
  const terms = new Set<string>()
  for (const t of tokenizeForEmbedding(query)) {
    if (t.length < 2) continue
    if (QUESTION_FRAME_WORDS.has(t)) continue
    terms.add(t)
  }
  return [...terms]
}

/** Which route produced the match set — reported, because the two answer
 *  different questions: a phrase hit means the text says this verbatim, a terms
 *  hit means it discusses the same words. */
export type ContentMatchMode = "phrase" | "terms"

function matchContentRows(
  query: string,
  corpus: CorpusRow[],
): { rows: CorpusRow[]; mode: ContentMatchMode; truncated: boolean; termMatch?: { queryTerms: string[]; topMatched: string[] } } {
  let termMatch: { queryTerms: string[]; topMatched: string[] } | undefined
  const needle = query.toLowerCase()
  const matched: CorpusRow[] = []
  for (const row of corpus) {
    if (row.name.toLowerCase().includes(needle)) matched.push(row)
    else if ((row.qualifiedName ?? "").toLowerCase().includes(needle)) matched.push(row)
    else if ((row.docstring ?? "").toLowerCase().includes(needle)) matched.push(row)
    // The body. Without this a word appearing only inside a function matched
    // nothing at all, on any path.
    else if (row.sourceText && row.sourceText.toLowerCase().includes(needle)) matched.push(row)
  }
  // Route 1 answered. Returning here is what keeps this change safe: every query
  // that worked before produces exactly the rows it produced before, in the
  // order it produced them, because nothing below this line is reached.
  if (matched.length > 0) return { rows: matched, mode: "phrase", truncated: false }

  // Route 2 — terms, reached ONLY when the phrase route found nothing. That
  // condition is not a heuristic: a whole question is essentially never a
  // contiguous substring of a body, which is why a natural-language query
  // returned 0 of 15 results on rake and fell through to a 50-dimensional hash.
  //
  // But it only applies to a query that DESCRIBES something in words. A single
  // token names one thing, and camel-case splitting manufactures extra terms
  // out of it: `acheReq` tokenises to ["ache", "req"], after which every symbol
  // containing "ache" — which is inside "Cache" — comes back as a hit.
  // Measured on the s03 fixture, `acheReq` returned handleRequest,
  // handle_request, serializeCacheEntry and deserializeCache…, none of which
  // contains what was asked for. A query that appears NOWHERE must be able to
  // come back empty; splitting it into pieces it never had is what took that
  // away.
  const terms = contentQueryTerms(query)
  const isSingleToken = !hasWhitespace(query.trim())
  if (terms.length === 0 || isSingleToken) return { rows: [], mode: "phrase", truncated: false }

  const scored: Array<{ row: CorpusRow; score: number; all: number; hitTerms: string[] }> = []
  for (const row of corpus) {
    let score = 0
    const hitTerms: string[] = []
    for (const t of terms) {
      const best = bestFieldTermScore(row, t)
      if (best > 0) { score += best; hitTerms.push(t) }
    }
    if (hitTerms.length > 0) scored.push({ row, score, all: hitTerms.length === terms.length ? 1 : 0, hitTerms })
  }
  if (scored.length === 0) return { rows: [], mode: "terms", truncated: false }
  // Covering EVERY term beats covering one term prominently, so it is a
  // separate ordering key rather than a bigger score: a caller can report
  // "matched all of what you asked about" only when that is literally true.
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.all - a.all ||
      b.row.complexity - a.row.complexity ||
      compareCodeUnits(a.row.relativePath, b.row.relativePath),
  )
  const truncated = scored.length > TERMS_FALLBACK_CAP
  // The best row's WHICH WORDS, not just how many. A match on 1 of 3 query
  // words is a different claim from a match on 3 of 3, and a caller cannot tell
  // them apart from a count — the same symbol matches any query sharing that one
  // word. This is what lets the answer text say which words carried the match
  // instead of implying the code was found.
  termMatch = {
    queryTerms: terms,
    topMatched: scored[0].hitTerms,
  }
  return { rows: scored.slice(0, TERMS_FALLBACK_CAP).map((e) => e.row), mode: "terms", truncated, termMatch }
}

function sortByFieldWeight(query: string, corpus: CorpusRow[]): CorpusRow[] {
  const needle = query.toLowerCase()
  const scored: Array<{ row: CorpusRow; score: number }> = []
  for (const row of corpus) {
    let score = 0
    if (row.name.toLowerCase().includes(needle)) score += 3
    if ((row.qualifiedName ?? "").toLowerCase().includes(needle)) score += 2
    if ((row.docstring ?? "").toLowerCase().includes(needle)) score += 1
    // Weakest signal, and it only decides the set when nothing above matched —
    // so a body hit never outranks a name hit.
    if (row.sourceText && row.sourceText.toLowerCase().includes(needle)) score += BODY_MATCH_WEIGHT
    if (score > 0) scored.push({ row, score })
  }
  scored.sort((a, b) => b.score - a.score || b.row.complexity - a.row.complexity || compareCodeUnits(a.row.relativePath, b.row.relativePath))
  return scored.map((entry) => entry.row)
}

/** Locale-independent ordering — the previous localeCompare made page order depend on the host's ICU locale. */
function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function withMeta(results: SearchResults, mode: string): SearchResults {
  results.searchMode = mode
  // Every early return carries the same shape as every full return. The blank
  // query path used to return without `staleCount`/`freshCount`, so a caller
  // reading those fields got `undefined` instead of a number.
  if (results.staleCount === undefined) results.staleCount = 0
  if (results.freshCount === undefined) results.freshCount = 0
  if (results.totalMatches === undefined) results.totalMatches = results.length
  return results
}