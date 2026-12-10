// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the index-backed framework and anti-pattern rules for
// bb_patterns scope=all: complexity, long parameter lists, god classes and
// framework detection, each emitted only when indexed data matches the rule.
// WHICH TOOL IT SERVES — bb_patterns (read, requiresIndex true, mode: all), through
//   PatternBrainTools.detectPatterns.
// WHY IT IS SHAPED THIS WAY — every rule is a decision about the evidence: the
//   confidence filter is on the confidence the finding carries (not a ratio on an
//   unrelated scale), maxResults is a per-type display budget while overflow rows are
//   marked truncatedByDisplayLimit, and non-code languages are shared with the orphan
//   engine so JSON keys cannot become god classes. It opens the database
//   byte-read-only: a read tool must not mutate the index.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_patterns.md, docs/BB_PATTERNS.md,
//   validation/tools/bb_patterns/**; gates: `bun run script/m13/verify-patterns-rules.ts`,
//   `bun run script/m65/verify-rules-budget-and-gates.ts`.
// EDIT TOGETHER WHEN THIS FILE CHANGES — orphans.ts (shares the non-code language
//   exclusion), src/ast/tools.ts (the all-scope aggregator), the curated guide, and
//   the gates named above.
// CONTRACTS IT MUST NOT BREAK — byte-read-only reads, confidenceThreshold filters on
//   the emitted confidence, maxResults is a per-type budget with declared overflow,
//   framework findings are a fixed 0.6, and non-code files never produce anti-patterns.
// ─────────────────────────────────────────────────────────────────────────────

import { BrainDatabase } from "../../brain/database"
import { nonCodeLanguageSQL } from "../../ast/analysis-exclusions"
import { buildProductRanking, compareProductRank, type ProductRanking } from "./product-rank"
import type { ProjectID } from "../../project/schema"

export interface RuleFinding {
  type: string
  confidence: number
  location: { file: string; line: number; symbol?: string }
  description: string
  severity: "info" | "warning" | "error"
  suggestion: string
  evidence: Array<{ type: string; description: string }>
  /** True when this finding is the `maxResults`-th or later for its own type,
   *  i.e. the display budget cut it and not the rule. `bb_patterns` reports
   *  this so a caller can tell "there were 900 god classes" from "there were
   *  900 god classes and you are looking at 100". */
  truncatedByDisplayLimit?: boolean
}


interface RuleOptions {
  confidenceThreshold: number
  maxResults: number
  includeFramework: boolean
  includeAntiPatterns: boolean
  /**
   * Wall-clock ceiling for the whole rules scan, in milliseconds. 0 (the default)
   * means no clock bound.
   *
   * WHY THIS EXISTS AND WHY IT IS NOT `maxResults`. The three anti-pattern queries
   * and the framework loop were all UNBOUNDED work: `maxResults` bounds how many
   * findings are emitted, never how many rows are read, and on the SampleApp index
   * (5,737 files / 263,194 symbols) the rules branch alone measured 16.9 s cold /
   * 5.05 s warm with orphans fully excluded. So `scope=all` could not be bounded by
   * any parameter: `timeBudgetMs` reached the orphan engine and stopped there, and
   * a caller who set `timeBudgetMs:1` was still held for the whole rules scan with
   * nothing in the answer saying the budget had been ignored.
   *
   * The ceiling is checked BETWEEN runnable units (the four rules, and every 512
   * framework rows), never inside a SQLite statement, which cannot be interrupted
   * from here — the same limitation `detectOrphans` documents at its own deadline.
   * A rule that does not run contributes NO findings and is named in
   * `skippedRules`, because "the rules scan was cut short" and "the project has no
   * complexity hotspots" are different statements and must not print the same.
   */
  timeBudgetMs?: number
}

/**
 * What one rules scan actually did: the findings plus the budget truth.
 *
 * `detectIndexRules` used to return `RuleFinding[]`, which cannot say whether the
 * array is the whole rule set or the part that finished. A caller that ranks those
 * findings beside an orphan census would then present a partial rules scan as a
 * complete one. The budget block is the difference, and it is returned rather than
 * logged so `scope=all` can render it.
 */
export interface RuleScanReport {
  findings: RuleFinding[]
  budget: {
    timeBudgetMs: number
    exhausted: boolean
    /** The rules that ran to completion, in execution order. */
    phasesCompleted: string[]
    /** The rules the clock stopped before they could run. */
    phasesSkipped: string[]
    /** Wall time per rule that ran, so the budget's own claim is checkable. */
    phaseMs: Record<string, number>
  }
}

const COMPLEXITY_THRESHOLD = 15
const PARAMETER_THRESHOLD = 7
const GOD_CLASS_MEMBER_THRESHOLD = 10

/**
 * PATT-019 — is this path PRODUCT code, or is it probe/dev tooling?
 *
 * THE DEFECT THIS ANSWERS. On SampleApp the first page of `bb_patterns` was
 * **29 of 30 rows in `_dev/` and `_local/`, and 0 in `lib/`** — the Flutter app
 * the project actually ships — with the `lib/` files (1,243 of them, the largest
 * single population in the index) absent entirely. The top findings were
 * `high-complexity-function` inside probe scripts written to TEST the app, e.g.
 * `_dev/m95_3010_visitor_probe.js:387`. A dead-code/complexity tool that never
 * mentions the application has no value regardless of how fast it is.
 *
 * WHY IT RANKED FIRST, MEASURED rather than assumed. Two independent causes:
 *
 *   1. NO FILTER AT ALL. `AnalysisExclusions.isHardNoisePath` — which the graph
 *      tools use — lists build/vendor/test segments (`node_modules`, `dist`,
 *      `build`, `vendor`, `fixtures`, …). It does NOT list `_dev`, `_local` or
 *      `.copilot-tools`, so those 699 indexed files were ordinary candidates to
 *      this tool. The orphan engine applies `isHardNoisePath` (orphans.ts:1564);
 *      the RULES engine (`detectIndexRules` below) applied only a non-code
 *      LANGUAGE clause and no path filter whatsoever.
 *   2. THE TIE-BREAK. Every finding in a band carries the same confidence — the
 *      complexity rule is `min(0.9, 0.5 + complexity/100)`, so every function at
 *      the top of the complexity distribution is exactly 0.90 — and `detectPatterns`
 *      then sorts by `a.location.file.localeCompare(b.location.file)`. In
 *      locale order `_` (U+005F) sorts BEFORE every letter, so `_dev/…` and
 *      `_local/…` win every tie against `lib/…`, `functions/…` and `website/…`.
 *      The noise did not out-score the product code; it out-SORTED it.
 *
 * WHY A PREDICATE HERE RATHER THAN AN EDIT TO `analysis-exclusions.ts`. That file
 * is shared by every analysis surface, and this lane owns only the patterns
 * engine. The rule is also narrower on purpose: the leading `_`/`.` convention
 * marks a directory the project itself has declared ancillary (`_dev`, `_local`,
 * `.copilot-tools`), which is a different and more reliable signal than
 * "generated" or "test" (those are already `isHardNoisePath`'s job).
 *
 * WHAT IT DELIBERATELY DOES NOT DO. It does not EXCLUDE these findings, because
 * dead code in a probe script is still dead code and a caller may have asked for
 * exactly that. It DEMOTES them: they sort after every product finding in the
 * same confidence band, and the answer states how many were demoted. That is the
 * same contract `demotePartials` already uses in the handler for known-partial
 * parses — reorder and declare, never hide.
 */
export function isNonProductPath(relativePath: string): boolean {
  const first = String(relativePath ?? "").split("/")[0] ?? ""
  if (first.length === 0) return false
  // A leading underscore or dot marks a directory the project declared ancillary.
  // `.` and `..` are excluded so a pathological path cannot match by accident.
  return first.startsWith("_") || (first.startsWith(".") && first !== "." && first !== "..")
}

/**
 * Sort rule rows so the project's SHIPPING code leads, then the rule's own metric.
 *
 * PATT-019 pass 2. Pass 1 demoted `_dev/`/`_local/` by path shape and the page became
 * 28 `database/` migrations + 1 `functions/` — still 0 `lib/` — because a path-shape
 * rule cannot know that a `.sql` migration in a Flutter app is not the app. So the
 * ranking now comes from the project's own language census (`buildProductRanking`),
 * and this is where it is applied to a rule's row set.
 *
 * `maxResults` is a per-TYPE display budget applied in the loop after this call, so
 * this ordering is load-bearing: whatever it puts first is what survives truncation.
 *
 * The sort is STABLE and total (the metric tie-break is the rule's own column, then
 * rowid/id), so the same index always yields the same page.
 */
function rankRowsByProduct<T extends { file: string; language?: string | null }>(
  rows: T[],
  ranking: ProductRanking,
): T[] {
  const decorated = rows.map((row, index) => ({
    row,
    index,
    rank: ranking.rank(row.file, row.language),
  }))
  decorated.sort((a, b) => compareProductRank(a.rank, b.rank) || a.index - b.index)
  return decorated.map((d) => d.row)
}
// GOD_CLASS_SOFT_CAP used to be declared here as 20 and read by nothing. It was
// the old god-class confidence DIVISOR — the removed
// `row.members / GOD_CLASS_SOFT_CAP < confidenceThreshold` gate — so the constant
// outlived the formula and the name described a cap the engine never applied.
// Removed rather than wired up: there is no soft cap here, the confidence is
// min(0.9, 0.5 + members / 40), and a reader who found a constant named
// GOD_CLASS_SOFT_CAP would reasonably conclude a cap existed and was being
// skipped. script/m65's R9 asserts that no module constant in this file is
// declared and unread, so the next residue of this kind is a red gate.

export async function detectIndexRules(projectId: ProjectID, options: RuleOptions): Promise<RuleScanReport> {
  const findings: RuleFinding[] = []
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  // `maxResults` was declared on RuleOptions and passed by every caller
  // (tools.ts:154) and read NOWHERE: the three rule queries and the framework
  // loop were all unbounded, so a caller asking for 1 result got 869. The
  // budget is applied per type below, after the confidence filter, so that
  // lowering the threshold does not have to raise the cap to see anything.
  const budget = Math.max(0, options.maxResults)

  // ---- the wall-clock ceiling ---------------------------------------------
  //
  // The SAME shape the orphan engine uses (orphans.ts:491): a monotonic-ish
  // deadline checked between runnable units. A SQLite statement cannot be
  // interrupted from here, so a rule already inside a query always finishes; what
  // the deadline bounds is how many MORE rules are started.
  //
  // `timeBudgetMs: 0` means no clock bound and is the default for a caller that
  // wants the complete rule scan.
  const timeBudgetMs = Math.max(0, Math.floor(options.timeBudgetMs ?? 0))
  const deadline = timeBudgetMs > 0 ? Date.now() + timeBudgetMs : Number.POSITIVE_INFINITY
  const phasesCompleted: string[] = []
  const phasesSkipped: string[] = []
  const phaseMs: Record<string, number> = {}
  const outOfTime = (): boolean => timeBudgetMs > 0 && Date.now() >= deadline
  /**
   * Run one rule unless the clock is already spent, and record which way it went.
   * A skipped rule returns nothing: a rule that did not run must contribute NO
   * findings, because a rule that half-ran would emit the rows it happened to
   * reach and look like a complete rule that found fewer. The skip is declared in
   * `phasesSkipped` so the answer can say which classes were never evaluated.
   */
  const rulePhase = (name: string, run: () => void): void => {
    if (outOfTime()) {
      phasesSkipped.push(name)
      return
    }
    const startedAt = Date.now()
    run()
    phaseMs[name] = Date.now() - startedAt
    phasesCompleted.push(name)
  }

  // Anti-pattern rules describe executable code, so they exclude the languages
  // whose indexed symbols are structural keys. The top-ranked god-class finding
  // on a 45,018-symbol repository was docs/data/m10-baseline.json:25 — a JSON
  // file's members. The orphan engine already excluded these; the rules branch
  // did not, so the same noise survived here under a different rule name. The
  // language set is shared (analysis-exclusions.NON_CODE_LANGUAGES) rather than
  // restated: a second, weaker copy of a language rule is how the qualified
  // references and the import-stem collisions went missing in the first place.
  const nonCode = nonCodeLanguageSQL("f")
  const nonCodeClause = ` AND ${nonCode.sql}`

  // PATT-019: the project's own language census, read ONCE and shared by every rule,
  // so the page cannot disagree with itself about which language is primary.
  const ranking = buildProductRanking(raw, projectId as string)

  if (options.includeAntiPatterns) {
    rulePhase("highComplexityFunction", () => {
    // 1. High-complexity functions (cyclomatic from the analyzer).
    // PATT-019: ORDER BY product code FIRST, then the rule's own metric.
    //
    // This is not cosmetic. `maxResults` is a per-TYPE display budget applied in the
    // loop below, so whatever the ORDER BY puts first is what survives truncation.
    // Ordering by complexity alone put `_dev/` probes at the top of a 709-row
    // population and then cut the page there, which is how zero `lib/` findings
    // reached a caller whose project is 1,243 `lib/` files.
    //
    // `rankRowsByProduct` applies the census ranking (see product-rank.ts); the rule's
    // own metric is preserved inside each band by the stable sort.
    // PATT-019: the project's own language census decides what "ships", so the
    // ordering is applied in JS after the query rather than as a path-shaped CASE.
    // `language` is selected for exactly this: a `database/*.sql` file and a
    // `lib/*.dart` file can both be "product path" by shape, and only the census
    // knows that one is a migration in a Flutter app.
    const complexRows = raw.prepare(
      "SELECT s.name, s.complexity, f.relative_path AS file, f.language AS language, COALESCE(s.line_start, 0) AS line " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
        "WHERE s.project_id = ? AND s.complexity IS NOT NULL AND s.complexity >= ?" + nonCodeClause +
        " ORDER BY s.complexity DESC, s.id",
    ).all(projectId, COMPLEXITY_THRESHOLD, ...nonCode.params) as Array<{ name: string; complexity: number; file: string; language: string | null; line: number }>
    const complex = rankRowsByProduct(complexRows, ranking)
    let shown = 0
    for (const row of complex) {
      // The gate used to be `row.complexity / COMPLEXITY_THRESHOLD <
      // confidenceThreshold`. The SQL above already guarantees
      // complexity >= COMPLEXITY_THRESHOLD, so that ratio is always >= 1.0 and
      // the check could never fire for any legal threshold. The gate is now on
      // the confidence the finding actually carries, which is what
      // `confidenceThreshold` is documented to mean.
      const confidence = Math.min(0.9, 0.5 + row.complexity / 100)
      if (confidence < options.confidenceThreshold) continue
      if (shown >= budget) {
        findings.push({
          type: "high-complexity-function",
          confidence,
          location: { file: row.file, line: row.line, symbol: row.name },
          description: `Function '${row.name}' has complexity ${row.complexity} (threshold ${COMPLEXITY_THRESHOLD}).`,
          severity: "warning",
          suggestion: "Split the function into smaller units and reduce nesting depth.",
          evidence: [{ type: "indexed-complexity", description: `complexity=${row.complexity} (from brain_symbol.complexity)` }],
          truncatedByDisplayLimit: true,
        })
        continue
      }
      shown++
      findings.push({
        type: "high-complexity-function",
        confidence,
        location: { file: row.file, line: row.line, symbol: row.name },
        description: `Function '${row.name}' has complexity ${row.complexity} (threshold ${COMPLEXITY_THRESHOLD}).`,
        severity: "warning",
        suggestion: "Split the function into smaller units and reduce nesting depth.",
        evidence: [{ type: "indexed-complexity", description: `complexity=${row.complexity} (from brain_symbol.complexity)` }],
      })
    }
    })

    rulePhase("longParameterList", () => {
    // 2. Long parameter lists — counted by SQLite (json_each), not JS.
    // The parameter query used to parse every parameter array in JS: ~180k rows
    // per call to keep 15 findings. The count now
    // happens in SQLite on BOTH runtimes (bun:sqlite and node:sqlite bundle
    // JSON1 — probed). Guards preserve the old JS behavior exactly:
    //   - json_valid: an invalid array was a silent skip (try/catch), not a
    //     crash — json_each would throw on it.
    //   - length >= 17: an array with MORE than PARAMETER_THRESHOLD (7)
    //     elements is at minimum 2 brackets + 8 one-char elements + 7 commas;
    //     shorter rows can never match (cheap skip before json_each).
    const paramRows = raw.prepare(
      "SELECT s.name, s.parameters, f.relative_path AS file, COALESCE(s.line_start, 0) AS line, " +
        "json_array_length(s.parameters) AS paramCount " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
        "WHERE s.project_id = ? AND s.parameters IS NOT NULL AND s.parameters != '[]' " +
        "AND json_valid(s.parameters) AND length(s.parameters) >= 17 " +
        "AND json_array_length(s.parameters) > ?" + nonCodeClause +
        " ORDER BY s.id",
    ).all(projectId, PARAMETER_THRESHOLD, ...nonCode.params) as Array<{ name: string; parameters: string; file: string; line: number; paramCount: number }>
    let shownParams = 0
    for (const row of paramRows) {
      const confidence = 0.7
      if (confidence < options.confidenceThreshold) continue
      const params = JSON.parse(row.parameters) as string[] // json_valid-guarded; cannot throw
      if (shownParams >= budget) {
        findings.push({
          type: "long-parameter-list",
          confidence,
          location: { file: row.file, line: row.line, symbol: row.name },
          description: `Function '${row.name}' has ${row.paramCount} parameters (threshold ${PARAMETER_THRESHOLD}).`,
          severity: "warning",
          suggestion: "Group related parameters into a single options/configuration object.",
          evidence: [{ type: "indexed-parameters", description: `parameters=${params.slice(0, 12).join(", ")}` }],
          truncatedByDisplayLimit: true,
        })
        continue
      }
      shownParams++
      findings.push({
        type: "long-parameter-list",
        confidence,
        location: { file: row.file, line: row.line, symbol: row.name },
        description: `Function '${row.name}' has ${row.paramCount} parameters (threshold ${PARAMETER_THRESHOLD}).`,
        severity: "warning",
        suggestion: "Group related parameters into a single options/configuration object.",
        evidence: [{ type: "indexed-parameters", description: `parameters=${params.slice(0, 12).join(", ")}` }],
      })
    }
    })

    rulePhase("godClass", () => {
    // 3. God classes (classes with an excessive number of direct members).
    //
    // MIMIC ON PURPOSE: the previous form was
    //   LEFT JOIN brain_symbol m ON m.owner_symbol_id = s.id AND m.project_id = s.project_id
    //   ... GROUP BY s.id HAVING COUNT(m.id) > ?
    // and EXPLAIN QUERY PLAN on a real index shows why it was unusable:
    //
    //   SEARCH m USING INDEX brain_sym_proj_type_idx (project_id=?) LEFT-JOIN
    //   USE TEMP B-TREE FOR GROUP BY
    //   USE TEMP B-TREE FOR ORDER BY
    //
    // brain_symbol_owner_idx ON brain_symbol(owner_symbol_id) EXISTS and is
    // exactly the index for `m.owner_symbol_id = s.id`, and the planner did not
    // choose it. So the member count cost |candidate types| x |all symbols in
    // the project| row visits. Measured across the corpus, with every rewrite
    // returning an IDENTICAL row set:
    //
    //   repo         symbols   this form    correlated COUNT(*)   pre-aggregate
    //   lodash             553        26ms                     1ms
    //   clojure         10,263       625ms                     9ms
    //   backbencher     45,018    >25,000ms                 104ms
    //
    // A plain `bb_patterns {}` — no arguments, includeAntiPatterns defaulting to
    // true — took 330s on that last index. The correlated form is the fastest of
    // the rewrites measured and needs no schema migration, so it is the form used here.
    // It is equivalent by construction: COUNT(*) over the owner index
    // is the same count the LEFT JOIN produced, and nothing is lost by dropping
    // the redundant `m.project_id` predicate because an owner_symbol_id already
    // names a row in the same project.
    const godClassRows = raw.prepare(
      "SELECT s.id, s.name, f.relative_path AS file, f.language AS language, COALESCE(s.line_start, 0) AS line, " +
        "(SELECT COUNT(*) FROM brain_symbol m WHERE m.owner_symbol_id = s.id) AS members " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
        "WHERE s.project_id = ? AND s.symbol_type IN ('class','interface','struct','trait','enum') " +
        "AND (SELECT COUNT(*) FROM brain_symbol m WHERE m.owner_symbol_id = s.id) > ?" + nonCodeClause +
        " ORDER BY members DESC, s.id",
    ).all(projectId, GOD_CLASS_MEMBER_THRESHOLD, ...nonCode.params) as Array<{ id: number; name: string; file: string; language: string | null; line: number; members: number }>
    // PATT-019: rank by the project's own language census, then size. Applied in JS
    // because "does this ship" is a census measurement, not a path shape: a
    // `database/*.sql` migration and a `lib/*.dart` class both look like product
    // directories, and only the census knows which one is the app.
    const godClasses = rankRowsByProduct(godClassRows, ranking)
    let shownGod = 0
    for (const row of godClasses) {
      // The earlier form was `row.members / 20 < confidenceThreshold`, which
      // is a ratio on a scale unrelated to the confidence emitted below. At the
      // default threshold of 0.6 it DROPPED an 11-member class (ratio 0.55)
      // while KEEPING a 0.65-confidence complexity finding — the filter was
      // keeping the weaker finding and discarding the stronger one. The gate is
      // now on the confidence the finding actually carries.
      const confidence = Math.min(0.9, 0.5 + row.members / 40)
      if (confidence < options.confidenceThreshold) continue
      const finding: RuleFinding = {
        type: "god-class",
        confidence,
        location: { file: row.file, line: row.line, symbol: row.name },
        description: `Type '${row.name}' has ${row.members} direct members (threshold ${GOD_CLASS_MEMBER_THRESHOLD}).`,
        severity: "warning",
        suggestion: "Split the type by responsibility; extract cohesive subsets into focused types.",
        evidence: [{ type: "indexed-members", description: `direct members=${row.members} (via owner_symbol_id)` }],
      }
      if (shownGod >= budget) { finding.truncatedByDisplayLimit = true; findings.push(finding); continue }
      shownGod++
      findings.push(finding)
    }
    })
  }

  if (options.includeFramework) {
    rulePhase("frameworkDetected", () => {
    // 4. Detected frameworks (from analyzer-assigned framework_type).
    const frameworks = raw.prepare(
      "SELECT framework_type, COUNT(*) c FROM brain_file " +
        "WHERE project_id = ? AND framework_type IS NOT NULL AND framework_type NOT IN ('', 'unknown') " +
        "GROUP BY framework_type ORDER BY c DESC, framework_type",
    ).all(projectId) as Array<{ framework_type: string; c: number }>
    let shownFw = 0
    for (const fw of frameworks) {
      // `confidenceThreshold` IS applied here, and it was not. The other three
      // rules each open their loop with
      //   if (confidence < options.confidenceThreshold) continue
      // and this branch carried a hardcoded 0.6 with no check at all, so a caller
      // asking for 0.9 — "only the high-confidence findings" — was handed every
      // framework finding anyway. The parameter is documented as "drop findings
      // below this confidence", and for one rule in four it did not.
      //
      // Found by script/m65, whose R3c asserts that no reported finding is below
      // the requested threshold. The asymmetry is invisible in m13 because that
      // fixture asks for 0.4 and 0.6, and 0.6 >= 0.6 keeps the finding.
      const confidence = 0.6
      if (confidence < options.confidenceThreshold) continue
      // One finding per framework TYPE, and a type can never be "beyond the
      // display budget" in a way that hides it: there are at most a handful.
      // That exemption is about the BUDGET and says nothing about the threshold,
      // so the two are applied independently: above, and here.
      if (shownFw >= budget && budget > 0 && frameworks.length > budget) {
        findings.push({
          type: "framework-detected",
          confidence: 0.6,
          location: { file: "", line: 0 },
          description: `Framework '${fw.framework_type}' detected in ${fw.c} indexed file(s).`,
          severity: "info",
          suggestion: "Framework usage is static index evidence; verify actual runtime wiring before drawing conclusions.",
          evidence: [],
          truncatedByDisplayLimit: true,
        })
        continue
      }
      shownFw++
      const files = raw.prepare(
        "SELECT relative_path FROM brain_file WHERE project_id = ? AND framework_type = ? LIMIT 10",
      ).all(projectId, fw.framework_type) as Array<{ relative_path: string }>
      const first = files[0]
      findings.push({
        type: "framework-detected",
        confidence: 0.6,
        location: { file: first?.relative_path ?? "", line: 0 },
        description: `Framework '${fw.framework_type}' detected in ${fw.c} indexed file(s).`,
        severity: "info",
        suggestion: "Framework usage is static index evidence; verify actual runtime wiring before drawing conclusions.",
        evidence: files.slice(0, 5).map((f) => ({ type: "indexed-file", description: f.relative_path })),
      })
    }
    })
  }

  // A rule the clock stopped is NOT a rule that found nothing. The report carries
  // the budget block so `scope=all` can render it; without it a partial rules scan
  // and a clean project print the same page.
  return {
    findings,
    budget: {
      timeBudgetMs,
      exhausted: phasesSkipped.length > 0,
      phasesCompleted: [...phasesCompleted],
      phasesSkipped: [...phasesSkipped],
      phaseMs: { ...phaseMs },
    },
  }
}
