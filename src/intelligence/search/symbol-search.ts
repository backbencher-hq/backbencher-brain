// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — symbol-name retrieval for bb_search `mode=symbols`: SQL
//   phases (exact, prefix, substring) with Unicode-aware case folding, language
//   and symbolKind filters, noise exclusion, deterministic ranking and freshness.
// WHICH TOOL IT SERVES — bb_search (mutability read, requiresIndex true,
//   modes: symbols, content, symbol, file — this engine owns `symbols` and routes
//   `content`/`regex` to their own engines).
// WHY IT IS SHAPED THIS WAY — a search must never silently under-answer: page
//   size and offset are normalised once, LIKE metacharacters are escaped so a
//   query stays a query, candidate caps scale with the page and reaching one is
//   reported (`truncated` + `truncationReason`), and the same toLowerCase() fold
//   decides eligibility and rank so "case-insensitive" cannot mean two things.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_search.md, docs/BB_SEARCH.md,
//   validation/tools/bb_search/**; gates: script/verify-search-modes.ts,
//   script/m13/verify-search-e2e.ts, script/m13/verify-search-honesty.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/search/regex-search.ts,
//   src/intelligence/search/content-search.ts, src/mcp/tools/bb_search/handler.ts,
//   validation/tools/bb_search/work/engine-probe.ts.
// CONTRACTS IT MUST NOT BREAK — declared bounds (`totalMatches`, `truncated`,
//   `truncationReason`), per-row `stale` flags, the LIKE-escape rule, and the
//   no-regex-for-parsing rule (search reads indexed AST facts only).
// ─────────────────────────────────────────────────────────────────────────────

import { BrainDatabase } from "../../brain/database"
import { checkResultsFreshness } from "../../brain/freshness"
import { AnalysisExclusions } from "../../ast/analysis-exclusions"
import type { ProjectID } from "../../project/schema"
import type { SearchOptions, SearchResults } from "../contracts"
import { readSymbolSnippet } from "../source-utils"

type Candidate = {
  id: string
  fileId: string
  name: string
  symbolType: string
  line: number
  lineEnd: number
  complexity: number
  relativePath: string
  filePath: string
  language: string
  /** 3 exact, 2 prefix, 1 inner substring — the phase that admitted the row. */
  phaseRelevance: number
}

// ── page-size domain ────────────────────────────────────────────────────────
// `maxResults` used to be read with `options.maxResults || 100`, which made
// limit:0 return 100 rows and let a negative value through to `LIMIT -N` —
// SQLite reads a negative LIMIT as "no limit", so the whole matching corpus was
// materialised and then sliced from the end. Page size is now normalized once,
// here, so every engine and every caller (MCP, CLI, library) agrees.
const DEFAULT_PAGE_SIZE = 100

function normalizePageSize(value: unknown): number {
  if (value === undefined || value === null) return DEFAULT_PAGE_SIZE
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n) || n < 0) return DEFAULT_PAGE_SIZE
  return n
}

function normalizeOffset(value: unknown): number {
  if (value === undefined || value === null) return 0
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n) || n < 0) return 0
  return n
}

// ── LIKE metacharacters ─────────────────────────────────────────────────────
// The query was interpolated straight into `name LIKE ?` with the pattern value
// built as `${query}%` / `%${query}%`. SQL LIKE gives `%` and `_` wildcard
// meaning, so the query for the identifier `get_user` also matched `getXuser`
// and the query `%` returned the entire corpus. Escaping is what makes a query a
// query again: `escapeLike` is applied to every user-supplied fragment, and the
// matching SQL always carries the same ESCAPE clause.
const LIKE_ESCAPE_CHAR = "\\"

function escapeLike(fragment: string): string {
  return fragment.split(LIKE_ESCAPE_CHAR).join(LIKE_ESCAPE_CHAR + LIKE_ESCAPE_CHAR).split("%").join(LIKE_ESCAPE_CHAR + "%").split("_").join(LIKE_ESCAPE_CHAR + "_")
}

const LIKE_ESCAPE_CLAUSE = ` ESCAPE '${LIKE_ESCAPE_CHAR}'`

// ── case folding ────────────────────────────────────────────────────────────
// SQLite's NOCASE collation and its LOWER() fold ASCII A–Z only. The ranking
// below folds with String.toLowerCase(), which folds every Unicode case pair.
// Fetching on one rule and ranking on another means a case-insensitive search
// silently loses e.g. the Greek spelling of Sisyphus in all caps against its
// lowercase form — in a product whose premise is 40+
// languages. So a query that contains any non-ASCII character takes a JS-side
// fold, and the SQL narrows the candidate set with the query's ASCII prefix
// (still index-backed) before that fold runs.
const NON_ASCII = /[^\x00-\x7F]/

function longestAsciiPrefix(value: string): string {
  let i = 0
  while (i < value.length && value.charCodeAt(i) < 128) i++
  return value.slice(0, i)
}

function foldEquals(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

// A phase is one SQL predicate plus how well a match it produces ranks.
type Phase = {
  clause: string
  /** 3 = whole name, 2 = name prefix, 1 = anywhere in the name. */
  relevance: number
  /** The value bound to the predicate's single `?`. */
  value: string
  /** Substring predicates cannot use the name index; they are fetched by id. */
  substring: boolean
  /** JS-side case fold, for queries SQL cannot fold (non-ASCII). */
  fold?: "equal" | "prefix" | "substring"
  /**
   * SRCH-013: the phase's SQL predicate is case-INSENSITIVE by construction
   * (`LIKE` with no pragma change, or a NOCASE clause) and must therefore be
   * re-decided byte-exactly in JS. A COLLATE on the LEFT operand does NOT do
   * this — measured on the index copy: `name LIKE ? COLLATE BINARY` still
   * returned 19 rows for `arpspoofer` where a byte-exact comparison returns 0,
   * because SQLite's LIKE ignores the left-operand collation and is ASCII-case-
   * insensitive unless the deprecated `case_sensitive_like` pragma is ON.
   */
  byteExact?: "prefix" | "substring"
}

// Rows the noise filter would remove anyway are filtered in SQL where the rule
// is expressible as a suffix/dir test, so a `node_modules` row can no longer
// consume the page budget before the legitimate rows are looked at. The rules
// that need a real path shape stay in JS — but they now run BEFORE the page
// slice instead of after, which is the difference between "the cap was full of
// noise" and "a short page".
function isNoiseCandidate(row: Candidate): boolean {
  return AnalysisExclusions.isHardNoisePath(row.relativePath) || AnalysisExclusions.isNoiseSymbolName(row.name)
}

export async function searchSymbols(projectId: ProjectID, rawQuery: string, options: SearchOptions = {}): Promise<SearchResults> {
  // READ-ONLY handle: a symbol query must not run schema migrations or move the
  // WAL. The handle validates the index and fails loudly instead of creating one.
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  if (options.mode === "content") {
    const { searchContent } = await import("./content-search")
    return searchContent(projectId, rawQuery, options)
  }
  if (options.mode === "regex" || options.regex) {
    const { searchRegex } = await import("./regex-search")
    return searchRegex(projectId, rawQuery, options)
  }

  // A query is trimmed before anything else. `content` mode already did this
  // (`searchContent` trims); symbols and regex did not, so the same string
  // found a symbol in one mode and nothing in another.
  const query = String(rawQuery ?? "").trim()
  const maxResults = normalizePageSize(options.maxResults)
  const offset = normalizeOffset(options.offset)
  if (!query) return emptyResult("symbol")

  const caseSensitive = options.caseSensitive === true
  const unicodeQuery = NON_ASCII.test(query)
  const phases = buildPhases(query, options.exact === true, caseSensitive, unicodeQuery)

  // The candidate budget has to grow with the page or paging silently ends
  // early: a `LIMIT 60` candidate set means `offset:60` is "no results" even
  // when ten thousand symbols match. It is bounded (FETCH_CAP_MAX) so the scan
  // stays interactive, and hitting the bound is REPORTED, not hidden.
  const budget = offset + maxResults
  const fetchCap = Math.min(FETCH_CAP_MAX, Math.max(MIN_FETCH_CAP, budget * 4))
  const idCap = Math.min(ID_CAP_MAX, Math.max(MIN_ID_CAP, budget * 4))

  const candidates: Candidate[] = []
  const seen = new Set<string>()
  const truncationReasons = new Set<string>()
  // A candidate cap means the scan stopped before the corpus was exhausted, so
  // the size of the candidate set is a FLOOR on the match set, not the match set
  // (SRCH-002). The candidate budget scales with `offset + limit`, which is why
  // the same query used to answer 29,667 rows at `limit:2000` and 80,937 rows at
  // `offset:19000` — a number called "total" that moves with the page. The flag
  // is set here, once, from the caps themselves rather than inferred by a
  // consumer from the text of `truncationReason`.
  let candidateCapReached = false

  for (const phase of phases) {
    const rows = await runPhase(raw, projectId, phase, { fetchCap, idCap, options, query, caseSensitive })
    if (rows.truncated) {
      truncationReasons.add(`candidate-cap:${phase.relevance}`)
      candidateCapReached = true
    }
    for (const row of rows.rows) {
      // First phase to admit a row wins, and the phases run strongest-first, so
      // a row matched by both the exact and the substring phase keeps the exact
      // score. Without the id guard, a multi-phase match was scored twice and
      // the `seen` set was consulted after the row had already been pushed.
      if (seen.has(row.id)) continue
      seen.add(row.id)
      candidates.push({ ...row, phaseRelevance: phase.relevance })
    }
  }

  // The noise filter is a SCOPE rule, not a cap: those rows are excluded from the
  // match set by definition. It still contributes a truncation REASON when it
  // removed rows (the caller's query did match them), but it does NOT make the
  // reported count a floor — the count is exact for the scope this tool defines.
  // A cap is the only thing that hides matches the scope would have kept.
  const kept = candidates.filter((row) => !isNoiseCandidate(row))
  if (candidates.length !== kept.length) truncationReasons.add("noise-filter")

  // Ranking: phase score, then production before tests, then complexity, then a
  // locale-INDEPENDENT path/name tie-break. `localeCompare` was locale-
  // dependent, so the same query could page differently on two machines.
  // THE FOLD MUST APPLY TO BOTH SIDES, INCLUDING ON THE ASCII PATH.
  //
  // `folded` was lowercased ONLY for a non-ASCII query; on the ASCII path it kept the caller's
  // spelling, while `score` still lowercased the candidate NAME. So the comparison was
  // `name.toLowerCase() === "Task"`, which is false for the one match that matters — the exact one.
  // MEASURED on the rake corpus (140 symbols matching `Task`):
  //     search "task"  -> `Task [class]` at rank 2 of 200
  //     search "Task"  -> the same symbol at rank 25 of 200
  // The asymmetry is invisible to a caller who happens to type lowercase, and it broke
  // `verify-a4-corpus`, whose whole subject is "does a read find the real class Task" at limit 3.
  // Both sides are now folded by the same rule, so an exact name outranks a prefix, which outranks
  // an interior match, whatever case the query was typed in.
  const folded = query.toLowerCase()
  const score = (name: string) => {
    const lower = name.toLowerCase()
    return lower === folded ? 3 : lower.startsWith(folded) ? 2 : 1
  }
  kept.sort((a, b) => {
    return (
      score(b.name) - score(a.name) ||
      (AnalysisExclusions.isTestPath(a.relativePath) ? 1 : 0) - (AnalysisExclusions.isTestPath(b.relativePath) ? 1 : 0) ||
      b.complexity - a.complexity ||
      compareCodeUnits(a.relativePath, b.relativePath) ||
      compareCodeUnits(a.name, b.name)
    )
  })

  const page = kept.slice(offset, offset + maxResults)
  // A page that does not reach the end of the ranked set is a second, independent
  // truncation — and one this tool can state exactly, because the size of the set
  // it was cut from is known. `truncated:true` beside `totalMatches=N` used to
  // mean only "a cap fired somewhere", so a caller could not tell "a candidate
  // cap hid matches" from "this is page 1 of 3", and the footer explained both
  // with the same sentence about the noise filter.
  const pageCut = offset + page.length < kept.length
  if (pageCut) truncationReasons.add("page-limit")
  const results: SearchResults = emptyResult("symbol")
  for (const row of page) {
    results.push({
      file: row.relativePath,
      fileId: row.fileId,
      line: row.line,
      column: 0,
      context: `${row.symbolType}: ${row.name}`,
      symbolName: row.name,
      symbolType: row.symbolType,
      language: row.language,
      matchType: "symbol",
      snippet: options.includeContent ? await readSymbolSnippet(row.filePath, row.line, row.lineEnd) || row.name : row.name,
      complexity: row.complexity,
      _relevance: score(row.name),
    })
  }
  results.totalMatches = kept.length
  // SRCH-002: the number above is the size of the RANKED set. A candidate cap
  // stops the scan before the corpus is exhausted, so in that case the number is
  // a FLOOR on the match set — and because the candidate budget scales with
  // `offset + limit`, the same query answered 29,667 rows at `limit:2000` and
  // 80,937 at `offset:19000` on the same index. The floor is now labelled as one.
  //
  // Two ways the set can be short of the match set, and both make the count a
  // floor OR void it entirely:
  //  - a CANDIDATE CAP fired: rows were never transferred, so the count is
  //    "at least this many" — the ranking saw a prefix of the matches;
  //  - the NOISE FILTER removed rows from a set that was itself complete: the
  //    count is exactly the number of in-scope matches, so it is COMPLETE for
  //    the scope this tool defines, and calling it a floor would over-claim.
  // A cap is therefore the only floor. `noiseRemoved` still contributes a
  // truncation REASON (matches were dropped) but not a floor label.
  results.truncated = truncationReasons.size > 0
  if (truncationReasons.size > 0) results.truncationReason = [...truncationReasons].sort().join(",")
  results.totalMatchesComplete = !candidateCapReached
  if (candidateCapReached) results.totalMatchesAtLeast = true
  applyFreshness(raw, results)
  return results
}

function emptyResult(mode: string): SearchResults {
  const results = [] as unknown as SearchResults
  results.searchMode = mode
  results.staleCount = 0
  results.freshCount = 0
  results.totalMatches = 0
  return results
}

/** Locale-independent ordering: UTF-16 code units, not ICU collation. */
function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function buildPhases(query: string, exact: boolean, caseSensitive: boolean, unicodeQuery: boolean): Phase[] {
  if (unicodeQuery) {
    // SRCH-013 (non-ASCII facet): when the caller asked for a CASE-SENSITIVE
    // search, the JS-side decision cannot be `toLowerCase() ===` — that fold is
    // the very thing being opted out of. The SQL clause still narrows, and the
    // byte-exact rule decides, exactly as it does on the ASCII path.
    if (caseSensitive) return unicodePhases(query, exact, "byte")
    // SQL cannot fold these, so each phase narrows with the query's ASCII prefix
    // (still an index-backed range scan when the query starts with ASCII) and
    // the accept/reject decision is made in JS with the SAME toLowerCase() the
    // ranking uses — so "case-insensitive" means one thing in this engine.
    // The narrowing prefix must be at least 2 characters to be selective; a
    // 1-character prefix on a large project matches most of the corpus, so the
    // non-ASCII path is used instead and the candidate cap bounds the scan.
    const asciiPrefix = longestAsciiPrefix(query)
    const narrow = asciiPrefix.length >= 2
    if (exact) {
      return narrow
        ? [{ clause: "s.name LIKE ? ESCAPE '\\'", relevance: 3, value: escapeLike(asciiPrefix) + "%", substring: false, fold: "equal" }]
        : [{ clause: "LENGTH(s.name) = LENGTH(?)", relevance: 3, value: query, substring: false, fold: "equal" }]
    }
    if (narrow) {
      // A prefix narrows to names SHARING the ASCII head; an exact match could
      // still differ later in the string, so the substring phase runs too.
      return [
        { clause: "s.name LIKE ? ESCAPE '\\'", relevance: 3, value: escapeLike(asciiPrefix) + "%", substring: false, fold: "equal" },
        { clause: "s.name LIKE ? ESCAPE '\\'", relevance: 2, value: escapeLike(asciiPrefix) + "%", substring: false, fold: "prefix" },
        { clause: "1 = 1", relevance: 1, value: "", substring: true, fold: "substring" },
      ]
    }
    // No usable ASCII prefix, so the SQL still has to choose the rows to
    // transfer. LENGTH is the one narrowing SQLite can express honestly for a
    // non-ASCII needle: a name equal to the query has the same character count,
    // and a name containing it cannot be shorter. Without it the fallback would
    // be "the first N rows in table order, then filter", which silently returns
    // nothing for a symbol that exists whenever the corpus is large.
    return [
      { clause: "LENGTH(s.name) = LENGTH(?)", relevance: 3, value: query, substring: true, fold: "equal" },
      { clause: "LENGTH(s.name) >= LENGTH(?)", relevance: 2, value: query, substring: true, fold: "prefix" },
      { clause: "LENGTH(s.name) >= LENGTH(?)", relevance: 1, value: query, substring: true, fold: "substring" },
    ]
  }
  if (exact) {
    // `exact` means "only names equal to the query" — under the caller's case
    // rule. It used to emit a bare `s.name = ?`, which is a BYTE comparison, so
    // `exact:true` silently overrode the default `caseSensitive:false` and hid
    // every case variant of the name the caller asked for.
    return [{ clause: caseSensitive ? "s.name = ?" : "s.name = ? COLLATE NOCASE", relevance: 3, value: query, substring: false }]
  }
  if (caseSensitive) {
    return [
      { clause: "s.name = ?", relevance: 3, value: query, substring: false },
      // SRCH-013 — CASE SENSITIVITY HAD TO BE MOVED OUT OF SQL.
      //
      // These two phases were `s.name LIKE ?` with no COLLATE, and `LIKE` is
      // ASCII-case-INSENSITIVE in SQLite unless the deprecated
      // `case_sensitive_like` pragma is ON (this process never sets it; the
      // index copy's pragma reads 0). So the prefix and substring phases of the
      // case-SENSITIVE branch accepted every case variant and `caseSensitive`
      // alone changed nothing: measured on the reference index, `arpspoofer`
      // answered `totalMatches=19` at BOTH settings while the byte-exact match
      // set is 0. `exact:true` was correct only because its clause is
      // `s.name = ?`, a byte comparison.
      //
      // `COLLATE BINARY` on the LEFT operand does NOT fix it — measured:
      // `name LIKE ? COLLATE BINARY` still returns the 19 rows. The honest
      // split is the one the engine already uses for case folding: let SQL
      // narrow the transferred rows, and decide the accept/reject in JS with
      // byte-exact comparisons (`byteExact`), exactly like `fold` decides the
      // case-INsensitive path.
      { clause: "s.name LIKE ? COLLATE NOCASE ESCAPE '\\'", relevance: 2, value: escapeLike(query) + "%", substring: false, byteExact: "prefix" },
      { clause: "s.name LIKE ? COLLATE NOCASE ESCAPE '\\'", relevance: 1, value: "%" + escapeLike(query) + "%", substring: true, byteExact: "substring" },
    ]
  }
  return [
    { clause: "s.name = ? COLLATE NOCASE", relevance: 3, value: query, substring: false },
    { clause: "s.name LIKE ? COLLATE NOCASE ESCAPE '\\'", relevance: 2, value: escapeLike(query) + "%", substring: false },
    { clause: "s.name LIKE ? COLLATE NOCASE ESCAPE '\\'", relevance: 1, value: "%" + escapeLike(query) + "%", substring: true },
  ]
}

/**
 * SRCH-013: the unicode phases, emitted once and shared by both case rules.
 *
 * `rule` names which JS decision decides the row: `fold` lowercases both sides
 * (the default, case-insensitive contract), `byte` compares UTF-16 bytes
 * (`caseSensitive:true`). The SQL narrowing is identical — it must only ever be
 * a SUPERSET of the answer, and it is index-backed where an ASCII head exists.
 */
function unicodePhases(query: string, exact: boolean, rule: "fold" | "byte"): Phase[] {
  const asciiPrefix = longestAsciiPrefix(query)
  const narrow = asciiPrefix.length >= 2
  const tag = (kind: "equal" | "prefix" | "substring") =>
    rule === "fold"
      ? { clause: "", fold: kind }
      : { clause: "", byteExact: (kind === "equal" ? "substring" : kind) as "prefix" | "substring" }
  const phase = (clause: string, relevance: number, value: string, substring: boolean, kind: "equal" | "prefix" | "substring"): Phase => {
    const decision = tag(kind)
    const kept: Phase = { clause, relevance, value, substring }
    if (decision.fold) kept.fold = decision.fold
    if (decision.byteExact) kept.byteExact = decision.byteExact
    return kept
  }
  if (exact) {
    return narrow
      ? [phase("s.name LIKE ? ESCAPE '\\'", 3, escapeLike(asciiPrefix) + "%", false, "equal")]
      : [phase("LENGTH(s.name) = LENGTH(?)", 3, query, false, "equal")]
  }
  if (narrow) {
    return [
      phase("s.name LIKE ? ESCAPE '\\'", 3, escapeLike(asciiPrefix) + "%", false, "equal"),
      phase("s.name LIKE ? ESCAPE '\\'", 2, escapeLike(asciiPrefix) + "%", false, "prefix"),
      phase("1 = 1", 1, "", true, "substring"),
    ]
  }
  return [
    phase("LENGTH(s.name) = LENGTH(?)", 3, query, true, "equal"),
    phase("LENGTH(s.name) >= LENGTH(?)", 2, query, true, "prefix"),
    phase("LENGTH(s.name) >= LENGTH(?)", 1, query, true, "substring"),
  ]
}

/** The predicate phases for the default (case-insensitive) search. Exported for the suite that pins the folding rule. */
export function symbolSearchPhases(query: string, exact: boolean, caseSensitive: boolean): Phase[] {
  return buildPhases(query, exact, caseSensitive, NON_ASCII.test(query))
}

// Candidate caps. These bound the un-indexable scans; they scale with the page
// so `offset` stays reachable, and reaching one sets `truncated` instead of
// quietly returning a short answer.
//
// The values are deliberately large. These caps exist to bound a SCAN, and the
// scan is the cheap part: on a 20k-symbol index, reading (id, name) for every
// row costs ~1s, while the earlier 2,000-row cap cost up to 5x recall on a real
// corpus (an exact query for `name` in phpunit returned 5,000 of 6,277 rows;
// rebar3's `format_error` returned 61 of 75). A cap small enough to be
// unnoticeable is not a cap, and a retrieval tool that silently under-answers
// is worse than a slow one — especially when it declares the cap only after
// the caller has already trusted the number.
const MIN_FETCH_CAP = 20000
const FETCH_CAP_MAX = 200000
const MIN_ID_CAP = 20000
const ID_CAP_MAX = 200000

/**
 * Chunk size for the id-set join.
 *
 * SQLite refuses a statement with more bound parameters than its compiled
 * limit, and one `IN (?, ?, …)` over a 20,000-row id set is a raw "too many SQL
 * variables" driver error reaching the caller for a query that should simply
 * return its matches.
 */
const ID_JOIN_CHUNK = 500

type PhaseRun = { rows: Candidate[]; truncated: boolean }

async function runPhase(
  raw: any,
  projectId: ProjectID,
  phase: Phase,
  ctx: { fetchCap: number; idCap: number; options: SearchOptions; query: string; caseSensitive: boolean },
): Promise<PhaseRun> {
  const { filters, params } = filterSql(ctx.options)
  const base = `${SELECT_COLUMNS} FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
       WHERE s.project_id = ? AND COALESCE(s.line_start, 0) > 0 AND s.name NOT LIKE '/%/%'${filters}`
  // Placeholder order follows TEXT order: `base` ends with the filter
  // predicates, so their values bind before the phase value and the LIMIT.
  // Supplying them after the phase value shifted every parameter by one, so a
  // filtered search bound the language to the name — and a filtered exact search
  // returned nothing at all while the unfiltered one worked.
  if (phase.fold) {
    // Folded scan: SQL only narrows the rows that get TRANSFERRED, and the
    // accept/reject decision is made in JS with the same toLowerCase() the
    // ranking uses — so the fold rule cannot disagree with the rank rule.
    // Some phases (e.g. `1 = 1` for substring fallback) carry no `?` in their
    // clause, so `phase.value` must not be bound — otherwise SQLite rejects
    // "too many parameter values" for the unused binding.
    const bindValue = phase.clause.includes("?") ? [phase.value] : []
    const rows = raw
      .prepare(`${base} AND ${phase.clause} LIMIT ?`)
      .all(projectId, ...params, ...bindValue, ctx.fetchCap) as Candidate[]
    return { rows: filterFolded(rows, phase, ctx.query), truncated: rows.length >= ctx.fetchCap }
  }
  if (!phase.substring) {
    const rows = raw.prepare(`${base} AND ${phase.clause} LIMIT ?`).all(projectId, ...params, phase.value, ctx.fetchCap) as Candidate[]
    // SRCH-013: a case-sensitive PREFIX phase narrows in SQL with NOCASE and is
    // therefore decided byte-exactly here, before the cap is reported — the cap
    // must describe rows that can still MATCH, not rows the fold let through.
    const kept = phase.byteExact ? filterByteExact(rows, phase, ctx.query) : rows
    return { rows: kept, truncated: rows.length >= ctx.fetchCap }
  }
  // Substring predicates cannot use the name index, so the id set is fetched
  // first and only those ids are joined — the join-inside-the-scan form measured
  // ~1.3s per query on 1M symbols. The clause is un-aliased here
  // because this query has no `s` alias: keeping the alias produced a raw
  // `no such column: s.name` out of every substring and prefix search.
  //
  // The filters are applied INSIDE this id query, joined to brain_file. They
  // used to run only on the second pass, which meant the candidate cap was
  // spent on rows the filter was about to discard: on a project where
  // `name LIKE '%e%'` matches 8000 rows and only 661 of them are `class`
  // symbols, `symbolKind:"class"` returned the first 661 of the *unfiltered*
  // 2000 and then dropped them — a filtered search that silently lost two
  // thirds of its matches while the unfiltered one worked.
  const { filters: idFilters, params: idFilterParams } = filterSql(ctx.options, "s", "f")
  const idRows = raw
    .prepare(
      `SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
       WHERE s.project_id = ? AND COALESCE(s.line_start, 0) > 0 AND s.name NOT LIKE '/%/%'${idFilters} AND ${phase.clause} LIMIT ?`,
    )
    .all(projectId, ...idFilterParams, phase.value, ctx.idCap) as Array<{ id: string }>
  if (idRows.length === 0) return { rows: [], truncated: false }
  const distinct = [...new Set(idRows.map((row) => row.id))]
  // The filter is re-applied here for the same reason the phase runs again: the
  // id set is the *candidate* set, and the joined row is what gets ranked. A
  // filter is never assumed to hold across the two.
  const rows: Candidate[] = []
  for (let start = 0; start < distinct.length; start += ID_JOIN_CHUNK) {
    const chunk = distinct.slice(start, start + ID_JOIN_CHUNK)
    const placeholders = chunk.map(() => "?").join(",")
    const page = raw
      .prepare(`${SELECT_COLUMNS} FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.id IN (${placeholders})${filters}`)
      .all(...chunk, ...params) as Candidate[]
    rows.push(...page)
  }
  // SRCH-013: the substring phase of the case-SENSITIVE branch narrows with a
  // NOCASE LIKE, so its acceptance is decided byte-exactly here. The id cap was
  // spent on a superset, which is the honest direction for a cap: it can only
  // over-report "more may exist", never invent a match.
  const decided = phase.byteExact ? filterByteExact(rows, phase, ctx.query) : rows
  return { rows: decided, truncated: idRows.length >= ctx.idCap }
}

const SELECT_COLUMNS = `SELECT s.id, s.file_id AS fileId, s.name, s.symbol_type AS symbolType,
           COALESCE(s.line_start, 0) AS line, COALESCE(s.line_end, 0) AS lineEnd, COALESCE(s.complexity, 0) AS complexity,
           f.relative_path AS relativePath, f.path AS filePath, COALESCE(f.language, 'unknown') AS language`

/**
 * Filter vocabulary, applied case-insensitively. `language` and `symbolKind`
 * are free-form strings in the public schema, so a caller writing "TypeScript"
 * or "Function" used to get a byte-identical "no results" to a wrong symbol
 * name. The stored vocabulary is lowercase, so NOCASE equality is the honest
 * comparison; an unknown value simply matches nothing, which the boundary
 * reports separately with the vocabulary.
 */
function filterSql(options: SearchOptions, symbolAlias = "s", fileAlias = "f"): { filters: string; params: unknown[] } {
  let filters = ""
  const params: unknown[] = []
  if (options.languages?.length) {
    filters += ` AND ${fileAlias}.language COLLATE NOCASE IN (${options.languages.map(() => "?").join(",")})`
    params.push(...options.languages)
  }
  if (options.symbolKind) {
    filters += ` AND ${symbolAlias}.symbol_type COLLATE NOCASE = ?`
    params.push(options.symbolKind)
  }
  return { filters, params }
}

function filterFolded(rows: Candidate[], phase: Phase, query: string): Candidate[] {
  const needle = query.toLowerCase()
  return rows.filter((row) => {
    const name = row.name.toLowerCase()
    if (phase.fold === "equal") return name === needle
    if (phase.fold === "prefix") return name.startsWith(needle)
    return name.includes(needle)
  })
}

/**
 * SRCH-013: the byte-exact accept/reject rule for a case-SENSITIVE search.
 *
 * `LIKE` cannot express this in SQLite without the deprecated
 * `case_sensitive_like` pragma, and attaching `COLLATE BINARY` to the LEFT
 * operand does not change that (measured: still case-insensitive). So the SQL
 * clause is only a NARROWING device here, and this function is the rule — the
 * same division of labour `filterFolded` already performs for the
 * case-insensitive path.
 */
function filterByteExact(rows: Candidate[], phase: Phase, query: string): Candidate[] {
  if (phase.byteExact === "prefix") return rows.filter((row) => row.name.startsWith(query))
  if (phase.byteExact === "substring") return rows.filter((row) => row.name.includes(query))
  return rows
}

function applyFreshness(raw: any, results: SearchResults): void {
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
    // A freshness failure must not erase the answer, but it must also not be
    // silent: the counts stay at their conservative default and the caller sees
    // staleCount 0 / freshCount 0 rather than a claim of freshness.
    results.freshnessError = true
  }
}
