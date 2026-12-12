// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the scoped complexity engine: {value, available} metrics, a bounded top-20 breakdown, and a maintainability index that is unavailable out of domain instead of clamped.
// WHICH TOOL IT SERVES — bb_analyze (mutability read, requiresIndex true, modes
//   complexity).
// WHY IT IS SHAPED THIS WAY — every metric must state its own availability, the scope must be resolved from a path rather than guessed, and a page must declare what it cut.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_analyze.md, docs/BB_ANALYZE.md, validation/tools/bb_analyze/**;
//   gates: npx tsx script/m13/verify-analyze-modes.ts, npx tsx script/verify-analyze.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_analyze/handler.ts,
//   script/tool-docs/curation/bb_analyze.ts, and the gates named above.
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, freshness flags,
//   the read/write boundary, and the no-regex policy (validation/tools/regex-allowlist.json).
// ─────────────────────────────────────────────────────────────────────────────

import { BrainDatabase } from "../../brain/database"
import type { ProjectID } from "../../project/schema"
import { normalizeScopePath } from "./dependencies"
import type { ComplexityMetric, ComplexityReport } from "../contracts"
import { makeProvenance } from "../evidence"

type SymRow = {
  id: string
  name: string
  symbolType: string
  complexity: number
  line: number
  lineEnd: number
  file: string
  fileId: string
}

const ENGINE = "complexity@intelligence"
const ENGINE_VERSION = "m10.04"

/**
 * The most placeholders SQLite accepts in ONE statement.
 *
 * Measured on this build: 32,766. It is a hard compile-time limit, not a
 * heuristic, and exceeding it does not degrade the answer — `better-sqlite3`
 * THROWS `SQLITE_ERROR: too many SQL variables` and the whole report is lost.
 */
const SQL_PLACEHOLDER_CEILING = 32_766

/**
 * Run an `IN (?)` query over an arbitrarily large id list, in batches.
 *
 * ANLZ-013. Scoped `complexity` on a BROAD target threw
 * `SqliteError: too many SQL variables` instead of answering — measured on
 * SampleApp: `target:"lib"` (30,000+ symbols, 2x that in the coupling clause)
 * died while `target:"lib/bloc"` (4,832) and `target:"test"` (9,530) worked. The
 * comment above the coupling query already DESCRIBED batching ("2x ids
 * placeholders: a broad target on a real repository produces tens of thousands
 * of them and SQLite refuses the statement outright, which surfaced as `error:
 * too many SQL variables` instead of an answer") — but no batching was ever
 * implemented, so the comment documented a fix that did not exist and the very
 * failure it names was still live.
 *
 * `reduce` is the caller's, so a SUM and an OR-COUNT can both be batched without
 * two copies of the chunking rule.
 */
function batchedIn<T>(
  ids: string[],
  perBatch: (chunk: string[]) => T,
  combine: (acc: T, next: T) => T,
  identity: T,
  /**
   * How many placeholders ONE id costs in the statement. The coupling query
   * binds each id TWICE (`source_symbol_id IN (…) OR target_symbol_id IN (…)`),
   * so a chunk of 32,766 ids is 65,532 placeholders — still over the ceiling.
   * The first version of this helper ignored the multiplier and the batched
   * query threw the same `too many SQL variables` the batching was added to
   * prevent, which is why the multiplier is a required part of the call.
   */
  placeholdersPerId = 1,
  /** Extra placeholders the statement binds outside the list (project_id, the
   *  coupling kind list) — subtracted from the budget so the TOTAL fits. */
  reservedPlaceholders = 0,
): T {
  if (ids.length === 0) return identity
  const budget = SQL_PLACEHOLDER_CEILING - reservedPlaceholders
  const perChunk = Math.max(1, Math.floor(budget / placeholdersPerId))
  let acc = identity
  for (let i = 0; i < ids.length; i += perChunk) {
    const chunk = ids.slice(i, i + perChunk)
    acc = combine(acc, perBatch(chunk))
  }
  return acc
}


const metric = (value: number | null): ComplexityMetric => ({ value, available: value !== null })

/** Escape %, _ and backslash so a caller-supplied path is a PATH, never a LIKE
 *  pattern. Character-wise on purpose: the input is data, not a pattern, and a
 *  character loop is the one formulation with no metacharacter to miss. The
 *  same rule appears in `dependencies` and `testing/test-intel`. */
function escapeLike(value: string): string {
  let out = ""
  for (const ch of value) out += ch === "\\" || ch === "%" || ch === "_" ? "\\" + ch : ch
  return out
}

/** Remove trailing slashes: "while the last character is '/', drop it". */
function stripTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value[end - 1] === "/") end--
  return value.slice(0, end)
}

/** The relationship types that are actually coupling. `exports` and `contains`
 *  are index bookkeeping; counting them inflated the reported number by 1.20x
 *  on bb's own src (37,929 vs 31,732) and 2.24x on a small corpus, and the same
 *  row count is also reported as stats.relationships — one number, two names,
 *  two implied meanings, in the same tool. */
export const COUPLING_RELATIONSHIP_TYPES = [
  "calls", "instantiates", "references", "uses", "imports", "extends", "implements",
  // EXTENDED 2026-10-18 (canonical vocabulary). These are real couplings and leaving them out
  // UNDER-reports the metric with no disclosure: `renders` is a component-to-component dependency,
  // `mixes_in` composes a supertype, `decorates` is a dependency on the decorator, and `part_of` is
  // a compilation-unit inclusion (module-level coupling, like imports). The two copies of this
  // constant are a known duplication; both are updated here and in the same words.
  "renders", "decorates", "mixes_in", "part_of",
] as const

const couplingClause = (): string => "relationship_type IN (" + COUPLING_RELATIONSHIP_TYPES.map(() => "?").join(",") + ")"

/**
 * Maintainability index, and the case where it is NOT computable.
 *
 * The formula is `171 - 5.2·ln(avgComplexity+1) - 16.2·ln(loc+1)`, a
 * Halstead-free variant. It is calibrated for a single unit: the `16.2·ln(loc+1)`
 * term drives the result negative for any scope above roughly 3·10⁴ non-blank
 * lines. The old code clamped that to 0 and reported `available: true`, so
 * backbencher-brain/src (165,567 lines) answered `maintainability: 0` — the
 * clamp, presented as a measurement of a real project.
 *
 * So a negative RAW value means the formula does not apply to this scope, and
 * the honest answer is `available: false`. A raw value of exactly 0 is a
 * genuine result and is reported as one.
 */
function maintainabilityIndex(cyclomaticAvg: number | null, loc: number | null): number | null {
  if (cyclomaticAvg === null || loc === null || loc <= 0) return null
  const raw = 171 - 5.2 * Math.log(cyclomaticAvg + 1) - 16.2 * Math.log(loc + 1)
  if (raw < 0) return null
  return Math.round(raw * 100) / 100
}

// Scope-correct complexity. Unavailable metrics are marked available:false and
// value:null rather than fabricated. depthOfInheritance is always unavailable
// until real hierarchy analysis exists (previously hardcoded to 1).
export async function analyzeComplexity(
  projectId: ProjectID,
  options: { scope?: "project" | "file" | "class" | "function"; target?: string; threshold?: number } = {},
): Promise<ComplexityReport> {
  const raw = await BrainDatabase.getRawInstance(projectId)
  const scope = options.scope ?? "project"
  const target = options.target ?? "entire project"

  const base =
    "SELECT s.id, s.name, s.symbol_type AS symbolType, COALESCE(s.complexity,0) AS complexity, " +
    "COALESCE(s.line_start,0) AS line, COALESCE(s.line_end,0) AS lineEnd, " +
    "f.relative_path AS file, f.id AS fileId " +
    "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ?"

  // M50.A2 residual: project scope used to fetch EVERY joined symbol row
  // (168,629 rows on the repo's own index) just to average a column and keep
  // the 20 biggest — measured at 1,265ms of a 1,188–1,203ms call. The
  // aggregates are computable in SQL and the breakdown only ever needs 20 rows,
  // so the fetch is bounded instead of materialized. Output is unchanged by
  // construction (same COUNT/SUM/AVG integer math, same top-20), proven by
  // script/m50/probe-complexity-phases.ts on the real index.
  if (scope === "project") {
    const agg = raw
      .prepare("SELECT COUNT(*) AS n, COALESCE(SUM(COALESCE(complexity,0)),0) AS total FROM brain_symbol WHERE project_id = ?")
      .get(projectId) as { n: number; total: number }
    const symbolCount = Number(agg.n)
    const totalCyclomatic = Number(agg.total)
    // Deterministic order: complexity desc, then name/id so ties cannot shuffle
    // between runs (the old JS sort inherited the query's unspecified row order).
    const topRows = raw
      .prepare(
        base +
          " ORDER BY COALESCE(s.complexity,0) DESC, s.name ASC, s.id ASC LIMIT 20",
      )
      .all(projectId) as SymRow[]
    const locRow = raw.prepare("SELECT COALESCE(SUM(line_count),0) AS lc, COUNT(*) AS fc FROM brain_file WHERE project_id = ?").get(projectId) as { lc: number; fc: number }
    const loc = Number(locRow.lc)
    const filesInScope = Number(locRow.fc)
    const couplingRow = raw
      .prepare("SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND " + couplingClause())
      .get(projectId, ...COUPLING_RELATIONSHIP_TYPES) as { c: number }
    const couplingEdges = Number(couplingRow.c)
    const cyclomaticAvg = symbolCount > 0 ? Math.round((totalCyclomatic / symbolCount) * 100) / 100 : null
    const maintainability = maintainabilityIndex(cyclomaticAvg, symbolCount > 0 ? loc : null)
    return {
      target,
      scope,
      metrics: {
        cyclomaticAvg: metric(cyclomaticAvg),
        cyclomaticTotal: metric(symbolCount > 0 ? totalCyclomatic : null),
        linesOfCode: metric(loc),
        couplingEdges: metric(couplingEdges),
        maintainability: metric(maintainability),
        depthOfInheritance: metric(null), // not computed yet — never fabricated
      },
      breakdown: topRows.map((s) => ({ name: s.name, type: s.symbolType, complexity: s.complexity, file: s.file, line: s.line })),
      symbolCount,
      // The breakdown is a page: at most the 20 highest-complexity symbols. Both
      // numbers are published so a 20-row list for a 206-symbol scope is never
      // read as the whole set.
      breakdownReturned: topRows.length,
      breakdownTruncated: symbolCount > topRows.length,
      filesInScope,
      // Project-wide: the two counts are the same question here.
      filesMatchingScope: filesInScope,
      couplingRelationshipTypes: [...COUPLING_RELATIONSHIP_TYPES],
      provenance: makeProvenance({ evidenceClass: "indexed", engine: ENGINE, engineVersion: ENGINE_VERSION, projectId, source: "brain_symbol+brain_file+brain_relationship", limitations: ["depthOfInheritance unavailable; cyclomatics use indexed heuristics not dynamic dispatch.", "breakdown carries at most the 20 highest-complexity symbols; breakdownReturned/breakdownTruncated state what was cut."] }),
    }
  }

  let symbols: SymRow[]
  // "exact-file" | "directory-prefix" for a file-shaped scope; undefined for a
  // symbol or project scope, where the question does not arise.
  let scopeMatch: ComplexityReport["scopeMatch"]
  if (scope === "function") {
    if (!options.target) throw new Error("Function name required for function scope")
    symbols = raw.prepare(base + " AND s.name = ? LIMIT 50").all(projectId, options.target) as SymRow[]
  } else if (scope === "class") {
    if (!options.target) throw new Error("Class name required for class scope")
    symbols = raw.prepare(base + " AND s.name = ? AND s.symbol_type = 'class' LIMIT 50").all(projectId, options.target) as SymRow[]
  } else if (scope === "file") {
    if (!options.target) throw new Error("File path required for file scope")
    const wanted = stripTrailingSlashes(options.target)
    // 1. an exact relative path — what a caller means, and unambiguous even
    //    when the path contains % or _.
    symbols = raw.prepare(base + " AND f.relative_path = ?").all(projectId, wanted) as SymRow[]
    // Which of the two file-shaped scopes this is. `scope` alone says "file"
    // for both, which reads as ONE file: measured on the atlas corpus,
    // `target: "src/wide"` reported `scope: "file"` with `filesInScope: 68`. A
    // reader who trusts the label concludes the metrics describe one file, and
    // `maintainability` — a per-unit index — is then read as a file's score
    // when it is a directory's.
    scopeMatch = "exact-file"
    // No `includes("/")` guard here. There was one, and it made every
    // TOP-LEVEL directory an invalid scope: a directory prefix needs no slash,
    // so `"ast"` never reached this branch and was refused as "no indexed file
    // matches" — on backbencher-brain/src, where 84 of 184 files live under
    // `ast/`, while `ast/real-nim-analyzer.ts` answered fine. The guard cannot
    // have been protecting anything, because a bare name that is not a path
    // matches no directory either and falls through to the same refusal below.
    // Measured on that corpus: `target: "ast"`, `"intelligence"` and `"mcp"`
    // were all refused; each holds 60-84 indexed files.
    if (symbols.length === 0) {
      // 2. a directory prefix, anchored at a separator so "src/util" cannot
      //    match "src/utilities", and ESCAPED so a % or _ is a character.
      symbols = raw
        .prepare(base + " AND f.relative_path LIKE ? ESCAPE '\\'")
        .all(projectId, escapeLike(wanted) + "/%") as SymRow[]
      scopeMatch = "directory-prefix"
    }
    if (symbols.length === 0) {
      // 3. REFUSE. The old code answered with `%target%` matched anywhere, so
      //    target "e" scoped 190 of 198 symbols across 90 files and target
      //    "hub" — a FUNCTION name — silently became a file filter, both still
      //    reported as scope:"file". A target that names no file and no
      //    directory is a mistake, and the honest answer says so.
      throw new Error(
        `complexity: no indexed file matches "${options.target}" — pass a project-relative file path (e.g. src/core/engine.ts) or a directory prefix (e.g. src/core). ` +
          // ANLZ-017: this sentence used to say "use bb_analyze mode=callers",
          // and ANLZ-016 RETIRED `callers` — so the remediation sent the caller
          // out of one refusal and straight into a second one. A remediation
          // that names a door that no longer exists is a confident wrong
          // instruction, which is worse than a vague one. The question this
          // sentence is really answering is "where do I ask about a symbol
          // instead of a path", and that door is bb_graph.
          `A symbol NAME is not a scope for this mode; to ask about a symbol, use bb_graph with {"symbol":"${options.target}","direction":"callers"} instead.`,
      )
    }
  } else {
    // Unreachable while the project branch above returns early; kept so an
    // unknown scope string still answers with the full project set rather than
    // silently returning nothing.
    symbols = raw.prepare(base).all(projectId) as SymRow[]
  }

  const symbolCount = symbols.length
  // Two different questions, and the report used to answer only one of them.
  //
  //   filesMatchingScope — how many indexed FILES the scope names
  //   filesInScope       — how many of those hold a SYMBOL the metrics are over
  //
  // They differ whenever a file in scope has no indexed symbol, and they
  // differed silently: on backbencher-brain/src, `target: "ast"` reported
  // `filesInScope: 83` while the scope holds 84 files, and `linesOfCode` — the
  // sum over the symbol-bearing files — was one file short of the scope with
  // nothing saying so. A reader checking the count against the store finds a
  // discrepancy they cannot explain, which is worse than a larger number.
  let filesMatchingScope = 0
  if (scope === "file" && options.target) {
    const clean = normalizeScopePath(options.target)
    const exact = raw.prepare(base + " AND f.relative_path = ?").all(projectId, clean) as SymRow[]
    if (exact.length > 0) {
      filesMatchingScope = new Set(exact.map((r) => r.fileId)).size
    } else {
      filesMatchingScope = Number(
        (
          raw
            .prepare("SELECT COUNT(*) c FROM brain_file f WHERE f.project_id = ? AND f.relative_path LIKE ? ESCAPE '\\'")
            .get(projectId, escapeLike(clean) + "/%") as { c: number }
        ).c ?? 0,
      )
    }
  }
  let filesInScope = 0
  let totalCyclomatic = 0
  const breakdown: ComplexityReport["breakdown"] = []
  for (const sym of symbols) {
    totalCyclomatic += sym.complexity
    breakdown.push({ name: sym.name, type: sym.symbolType, complexity: sym.complexity, file: sym.file, line: sym.line })
  }
  breakdown.sort((a, b) => b.complexity - a.complexity)

  const cyclomaticAvg = symbolCount > 0 ? Math.round((totalCyclomatic / symbolCount) * 100) / 100 : null

  // Lines of code: scope-consistent. Function/class -> sum symbol spans.
  // File -> that file's line_count. (Project returned above.)
  let loc: number | null = null
  if (scope === "function" || scope === "class") {
    // A SYMBOL'S SPAN IS INCLUSIVE: line_end - line_start + 1.
    //
    // The exclusive form (`lineEnd - line` when lineEnd > line, else 0) returned 0 for a
    // symbol that starts and ends on the same line — a one-line function, which is
    // extremely common in TypeScript — and 0 is ALSO what an unresolved span returns. So
    // the metric could not distinguish "a real one-line function" from "we do not know
    // where this thing is", and downstream `maintainabilityIndex` bails out on `loc <= 0`
    // and reports the metric unavailable.
    //
    // Measured on the analyze gate's own fixture: `alpha` is
    // `export function alpha(): number { return beta() + gamma() }` — one line, resolved,
    // symbolCount 1 — and the report said linesOfCode 0. The gate could not see it because
    // its assertion was `>= 0`; that assertion is now `>= 1` (G-3/T5) and this is the bug
    // it surfaces.
    loc = symbols.reduce((sum, s) => sum + (s.lineEnd >= s.line ? s.lineEnd - s.line + 1 : 0), 0)
  } else if (scope === "file" && symbols.length > 0) {
    // symbols[0] is whatever an unordered query returned first. Every other
    // metric in the same response is over ALL matched symbols, so a many-file
    // scope was scored against ONE file's line count: measured, target "src"
    // gave 163 symbols with linesOfCode 2, and maintainability was derived from
    // it — 149.57 on a 0-171 scale, i.e. "excellent" for a scope spanning 83
    // files.
    const fileIds = [...new Set(symbols.map((s) => s.fileId))]
    const row = batchedIn<{ lc: number; fc: number }>(
      fileIds,
      (chunk) =>
        raw
          .prepare("SELECT COALESCE(SUM(line_count),0) AS lc, COUNT(*) AS fc FROM brain_file WHERE id IN (" + chunk.map(() => "?").join(",") + ")")
          .get(...chunk) as { lc: number; fc: number },
      (acc, next) => ({ lc: acc.lc + next.lc, fc: acc.fc + next.fc }),
      { lc: 0, fc: 0 },
      1,
      0,
    )
    loc = row.lc
    filesInScope = row.fc
  }

  // Coupling edges touching the scoped symbols. (Project counted above.)
  let couplingEdges: number | null = null
  if (symbols.length > 0) {
    // 2x ids placeholders: a broad target on a real repository produces tens
    // of thousands of them and SQLite refuses the statement outright, which
    // surfaced as `error: too many SQL variables` instead of an answer.
    const ids = symbols.map((s) => s.id)
    // ONE placeholder list per side, and the chunk is sized so that the 2x
    // placeholders the statement needs still fit the ceiling.
    couplingEdges = batchedIn<number>(
      ids,
      (chunk) => {
        const placeholders = chunk.map(() => "?").join(",")
        const row = raw.prepare(
          "SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND " + couplingClause() + " AND (" +
            "source_symbol_id IN (" + placeholders + ") OR target_symbol_id IN (" + placeholders + "))",
        ).get(projectId, ...COUPLING_RELATIONSHIP_TYPES, ...chunk, ...chunk) as { c: number }
        return Number(row.c)
      },
      (acc, next) => acc + next,
      0,
      // Each id is bound on BOTH sides of the OR.
      2,
      1 + COUPLING_RELATIONSHIP_TYPES.length,
    )
  } else {
    // An empty scope has no coupling by construction, not by measurement.
    // 0/available:true is the one metric in the report claiming a measurement
    // nobody took — and it is the metric an agent uses to decide "this file
    // is decoupled".
    couplingEdges = null
  }

  // Maintainability index. See maintainabilityIndex: unavailable when the
  // scope has no LOC, and unavailable — not clamped to 0 — when the formula's
  // own domain does not cover the scope.
  const maintainability = symbolCount > 0 ? maintainabilityIndex(cyclomaticAvg, loc) : null

  return {
    target,
    scope,
    metrics: {
      cyclomaticAvg: metric(cyclomaticAvg),
      cyclomaticTotal: metric(symbolCount > 0 ? totalCyclomatic : null),
      linesOfCode: metric(loc),
      couplingEdges: metric(couplingEdges),
      maintainability: metric(maintainability),
      depthOfInheritance: metric(null), // not computed yet — never fabricated
    },
    breakdown: breakdown.slice(0, 20),
    symbolCount,
    // The breakdown is a page: at most the 20 highest-complexity symbols. Both
    // numbers are published so a short list is never read as the whole set.
    breakdownReturned: Math.min(breakdown.length, 20),
    breakdownTruncated: breakdown.length > 20,
    filesInScope,
    filesMatchingScope,
    scopeMatch,
    couplingRelationshipTypes: [...COUPLING_RELATIONSHIP_TYPES],
    provenance: makeProvenance({ evidenceClass: "indexed", engine: ENGINE, engineVersion: ENGINE_VERSION, projectId, source: "brain_symbol+brain_file+brain_relationship", limitations: ["depthOfInheritance unavailable; cyclomatics use indexed heuristics not dynamic dispatch.", "breakdown carries at most 20 symbols; breakdownReturned/breakdownTruncated state what was cut."] }),
  }
}
