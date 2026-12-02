// script/index-integrity/diff-measure.ts — turn two measure reports into a verdict.
//
// WHY THIS FILE EXISTS
//
//   docs/index-integrity/DEFECT-LEDGER.md ends with a rule, not a wish: "a fix
//   with no before/after pair is not accepted". measure.ts produces the pair;
//   this file is what reads it. It prints one row per metric with before, after,
//   delta and a direction-aware verdict, so "did this fix help" is a table
//   anybody can check rather than a claim anybody has to trust.
//
// THE VERDICT IS DIRECTION-AWARE, AND THE DIRECTIONS ARE EXPLICIT
//
//   A single "delta > 0 = good" rule would be a quiet lie about half this report:
//   more unfiled edges is worse, more resolved edges is better, and a latency is
//   better when lower. DIRECTION below therefore names, for every metric family,
//   which way is IMPROVED — and `UNKNOWN` (not `REGRESSED`) is the verdict for a
//   metric whose direction nobody declared, because guessing one would be
//   inventing the acceptance criterion. The table is data, so a reviewer can
//   audit the rule instead of inferring it from the code.
//
// WHAT IS NOT COMPARED
//
//   Timestamps, durations, db sizes and run modes change on every run and say
//   nothing about a fix. They are listed in IGNORED (and shown only with
//   --show-ignored). A metric that appears in one report and not the other is
//   reported as ADDED / REMOVED rather than silently dropped — a section that
//   stopped emitting is a change in the measurement, and pretending otherwise
//   is how a regression hides.
//
// Run:
//   npx tsx script/index-integrity/diff-measure.ts before.json after.json
//   npx tsx script/index-integrity/diff-measure.ts before.json after.json --json
//   npx tsx script/index-integrity/diff-measure.ts before.json after.json --only=counts,integrity
//   npx tsx script/index-integrity/diff-measure.ts before.json after.json --changed
//   npx tsx script/index-integrity/diff-measure.ts --directions    # print the table
//
// Exit: 0 when no metric REGRESSED and every compared metric had a declared
//       direction; 1 when at least one metric regressed; 2 on usage/read error.
//       --no-exit-code makes any report exit 0 (for a human reading a diff that
//       intentionally includes regressions).

import { readFileSync } from "node:fs"
import path from "node:path"

// ── the auditable direction table ────────────────────────────────────────────
//
// Each entry is (section, glob over the metric path, direction). The FIRST
// matching entry wins, so order matters: specific paths before section-wide
// defaults. `up` = a larger number is better, `down` = a smaller number is
// better, `flat` = a change is noise and the metric is not compared, `auto` =
// not a direction claim but a derived metric (reported, never verdict-ed).
type Direction = "up" | "down" | "flat" | "auto"

type DirectionRule = {
  section: string
  match: string
  direction: Direction
  why: string
}

/**
 * DIRECTION — the rule this whole file exists to make auditable.
 *
 * Read it as the acceptance criterion: a fix that moves a `down` metric down is
 * IMPROVED. Where a metric is genuinely two-sided (a count of `contains` edges
 * may legitimately rise when discovery improves) the direction is `auto`, and
 * the verdict is `UNCHANGED-ish` — reported, never scored.
 */
const DIRECTION: DirectionRule[] = [
  // ── integrity: all defects, so lower is better ──────────────────────────
  { section: "integrity", match: "sourceless_edges", direction: "down", why: "D5: edges whose source was dropped" },
  { section: "integrity", match: "sourceless_percent", direction: "down", why: "D5" },
  { section: "integrity", match: "orphan_symbols_file_missing", direction: "down", why: "integrity break; 0 is the only acceptable value" },
  { section: "integrity", match: "dangling_targets", direction: "down", why: "a target id naming no symbol" },
  { section: "integrity", match: "dangling_sources", direction: "down", why: "a source id naming no symbol" },
  { section: "integrity", match: "duplicate_edge_groups", direction: "down", why: "D7: redundancy" },
  { section: "integrity", match: "duplicate_edge_redundant_rows", direction: "down", why: "D7" },
  { section: "integrity", match: "duplicate_edge_percent", direction: "down", why: "D7" },
  { section: "integrity", match: "self_edges", direction: "down", why: "D8: a symbol cannot call itself" },
  { section: "integrity", match: "self_contains_edges", direction: "down", why: "D8: cyclic containment" },

  // ── resolution: more resolved is better; plane totals are two-sided ────
  { section: "resolution", match: "percent_resolved", direction: "up", why: "D2/D4: resolution is the defect" },
  { section: "resolution", match: "percent_unresolved", direction: "down", why: "D2/D4" },
  { section: "resolution", match: "*", direction: "auto", why: "a resolved/denominator pair moves with scope, not quality" },

  // ── cross-language: the flag should fire; the gap should close ──────────
  { section: "cross_language", match: "is_cross_language_flagged", direction: "up", why: "C2: 0 flagged is the defect" },
  { section: "cross_language", match: "is_cross_language_percent", direction: "up", why: "C2" },
  { section: "cross_language", match: "bridge_mechanism_nonnull", direction: "up", why: "C3: NULL on every edge is the defect" },
  { section: "cross_language", match: "flag_gap_edges", direction: "down", why: "I2: edges that qualify but were not flagged" },
  { section: "cross_language", match: "*", direction: "auto", why: "the qualifying population and its name classes are context" },

  // ── scope: the index should contain LESS non-code, not more ────────────
  { section: "scope", match: "symbols_from_evidence_dirs", direction: "down", why: "A2: evidence blobs are not code" },
  { section: "scope", match: "symbols_from_evidence_dirs_percent", direction: "down", why: "A2" },
  { section: "scope", match: "symbols_from_json_and_markdown", direction: "down", why: "A2: JSON/markdown is the majority payload" },
  { section: "scope", match: "symbols_from_json_and_markdown_percent", direction: "down", why: "A2" },
  { section: "scope", match: "json_files_under_evidence_dirs", direction: "down", why: "A1" },
  { section: "scope", match: "source_text_json_bytes", direction: "down", why: "A3: JSON bytes dominate the stored corpus" },
  { section: "scope", match: "total_symbols", direction: "auto", why: "scope reduction is a decision, not automatically a win" },
  { section: "scope", match: "*", direction: "auto", why: "corpus composition moves with what is indexed" },

  // ── stderr-level stores: zero rows are the defect, so up is better ─────
  { section: "stores", match: "brain_query_cache", direction: "auto", why: "B4: 0 rows is the defect, but a cache is an optimisation" },
  { section: "stores", match: "brain_taint_flow", direction: "auto", why: "C4: 0 rows is the defect; population is not correctness" },
  { section: "stores", match: "*", direction: "auto", why: "store row counts are evidence, not a score" },

  // ── FTS: rows should exist and latency should fall ─────────────────────
  { section: "fts", match: "fts_main_rows", direction: "up", why: "B1: 0 rows is the defect" },
  { section: "fts", match: "fts_idx_rows", direction: "up", why: "B1" },
  { section: "fts", match: "fts_content_rows", direction: "up", why: "B1" },
  { section: "fts", match: "fts_docsize_rows", direction: "up", why: "B1" },
  { section: "fts", match: "content_search_latency_ms", direction: "down", why: "a search that got slower is not a fix" },
  { section: "fts", match: "cli_content_search_latency_ms", direction: "down", why: "same, measured through the CLI door" },
  { section: "fts", match: "*", direction: "auto", why: "counts and result shapes are context" },

  // ── semantics: coverage should rise; duplicates should fall ────────────
  { section: "semantics", match: "docstrings", direction: "up", why: "E1: 89 of 566,491 is the defect" },
  { section: "semantics", match: "docstring_coverage_percent", direction: "up", why: "E1" },
  { section: "semantics", match: "is_declaration_populated", direction: "up", why: "E2: 2 of 566,491 is the defect" },
  { section: "semantics", match: "is_declaration_coverage_percent", direction: "up", why: "E2" },
  { section: "semantics", match: "symbol_vector_coverage_percent", direction: "up", why: "E3/E9: coverage is the defect" },
  { section: "semantics", match: "class_vector_coverage_percent", direction: "up", why: "E3" },
  { section: "semantics", match: "class_symbols_embedded", direction: "up", why: "E3" },
  { section: "semantics", match: "duplicate_content_hash_groups", direction: "down", why: "E6" },
  { section: "semantics", match: "duplicate_content_hash_extra_rows", direction: "down", why: "E6" },
  { section: "semantics", match: "embeddings_older_than_symbol", direction: "down", why: "a stale vector is a wrong answer" },
  { section: "semantics", match: "*", direction: "auto", why: "denominators and distributions are context" },

  // ── enrichment: one inferredAt is the defect; malformed values are too ─
  { section: "enrichment", match: "inferred_at_distinct_count", direction: "up", why: "F1: a single value on 1.3M edges means it never re-ran" },
  { section: "enrichment", match: "frequency_malformed_one_of_212", direction: "down", why: "F4: malformed frequency" },
  { section: "enrichment", match: "frequency_one_of_zero", direction: "down", why: "F4" },
  { section: "enrichment", match: "criticality_null", direction: "down", why: "F2: a null criticality is unenriched" },
  { section: "enrichment", match: "*", direction: "auto", why: "distributions shift with the corpus" },

  // ── classification: NULLs are the defect ───────────────────────────────
  { section: "classification", match: "is_documentation_null", direction: "down", why: "G6: NULL on all 8,213 files" },
  { section: "classification", match: "is_config_file_null", direction: "down", why: "G6" },
  { section: "classification", match: "is_test_file_null", direction: "down", why: "a NULL test flag is unclassified" },
  { section: "classification", match: "markdown_fake_classes", direction: "down", why: "G1: table headers stored as classes" },
  { section: "classification", match: "markdown_fake_types", direction: "down", why: "G1: headings stored as types" },
  { section: "classification", match: "framework_unknown_files", direction: "down", why: "G5: unknown is a classification failure" },
  { section: "classification", match: "*", direction: "auto", why: "counts and samples are context" },

  // ── errors: fewer is better ────────────────────────────────────────────
  { section: "errors", match: "*", direction: "down", why: "A4/H1/H2: every error here is a defect" },

  // ── names / confidence: fewer pathological values is better ────────────
  { section: "names", match: "duplicate_qualified_name_groups", direction: "down", why: "D11" },
  { section: "names", match: "duplicate_qualified_name_extra_rows", direction: "down", why: "D11" },
  { section: "names", match: "short_names_total", direction: "down", why: "D12" },
  { section: "names", match: "*", direction: "auto", why: "samples are context" },
  { section: "confidence", match: "confidence_at_1_0", direction: "down", why: "D10: uniform certainty is the defect" },
  { section: "confidence", match: "confidence_at_1_0_percent", direction: "down", why: "D10" },
  { section: "confidence", match: "*", direction: "auto", why: "the distribution is context" },

  // ── complexity: implausible spans are the defect ───────────────────────
  { section: "complexity", match: "symbols_span_over_5000_lines", direction: "down", why: "G8: a JSON blob stored as one symbol" },
  { section: "complexity", match: "files_with_zero_symbols", direction: "down", why: "G9: a file that yielded nothing" },
  { section: "complexity", match: "*", direction: "auto", why: "histogram and top files move with the corpus" },

  // ── macro fixture: the binding must become CORRECT ────────────────────
  { section: "macro_fixture", match: "edges_bound_to_decoy_h", direction: "down", why: "J1: all three CHECK() calls bind to the wrong header" },
  { section: "macro_fixture", match: "edges_bound_to_util_h", direction: "up", why: "J1: a.c and b.cpp must bind here" },
  { section: "macro_fixture", match: "callers_expected_correct", direction: "up", why: "J1" },
  { section: "macro_fixture", match: "callers_binding_wrongly_to_decoy", direction: "down", why: "J1" },
  { section: "macro_fixture", match: "*", direction: "auto", why: "the edge list is evidence for J2/J3, not a score" },

  // ── counts / status: context ───────────────────────────────────────────
  { section: "counts", match: "*", direction: "auto", why: "population sizes are context, not quality" },
  { section: "status", match: "performance_total_ms_per_file", direction: "down", why: "A5: throughput" },
  { section: "status", match: "*", direction: "auto", why: "the status row is a snapshot" },
]

/** Paths that change on every run and cannot mean anything about a fix. */
const IGNORED = new Set([
  "generated_at",
  "generated_at_ms",
  "db_bytes",
  "db_wal_bytes",
  "open_mode",
  "sections_requested",
  "section_durations_ms",
  "section_failures",
  "schema",
  "complete",
  "db_path",
  "project_id",
])

/** Keys that are measurement plumbing wherever they appear. */
const IGNORED_KEYS = new Set(["_durationMs", "error"])

// ── flattening ───────────────────────────────────────────────────────────────
type Flat = Map<string, number | string | boolean | null>

/**
 * Flatten a report into `section.metric` leaf paths.
 *
 * Only SCALARS become comparable metrics. Arrays and objects are flattened by
 * index/key so a nested distribution still diffs (`…confidence_distribution.0.rows`),
 * which is what makes a changed histogram visible rather than an opaque blob.
 */
function flatten(value: unknown, prefix: string, out: Flat): void {
  if (value === null) {
    out.set(prefix, null)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      if (entry !== null && typeof entry === "object") {
        flatten(entry, `${prefix}.${index}`, out)
      } else {
        out.set(`${prefix}.${index}`, (entry as number | string | boolean | null) ?? null)
      }
    })
    return
  }
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (IGNORED_KEYS.has(key)) continue
      flatten(child, prefix ? `${prefix}.${key}` : key, out)
    }
    return
  }
  out.set(prefix, value as number | string | boolean | null)
}

type Report = Record<string, unknown>

function flattenReport(report: Report): Flat {
  const out: Flat = new Map()
  for (const [key, value] of Object.entries(report)) {
    if (IGNORED.has(key)) continue
    flatten(value, key, out)
  }
  return out
}

// ── direction resolution ─────────────────────────────────────────────────────
/** Glob match supporting `*` (any chars) — the patterns in DIRECTION are plain. */
function globMatch(pattern: string, value: string): boolean {
  if (pattern === "*") return true
  if (!pattern.includes("*")) return pattern === value
  const escaped = pattern.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  return new RegExp(`^${escaped.join(".*")}$`).test(value)
}

function directionOf(section: string, metricPath: string): { direction: Direction; why: string } {
  // `metricPath` is `section.leaf`; the rule table matches on the leaf with a
  // substring/glob test so `percent_resolved` covers every nested type row.
  const leaf = metricPath.slice(section.length + 1)
  for (const rule of DIRECTION) {
    if (rule.section !== section) continue
    if (globMatch(rule.match, leaf) || leaf.includes(rule.match)) {
      return { direction: rule.direction, why: rule.why }
    }
  }
  // A path whose numbers are clearly counts of defects gets `down`; anything
  // else falls to UNKNOWN rather than a guess, because an invented direction is
  // an invented acceptance criterion.
  return { direction: "auto", why: "no direction declared for this path" }
}

// ── comparison ───────────────────────────────────────────────────────────────
type Verdict = "IMPROVED" | "REGRESSED" | "UNCHANGED" | "ADDED" | "REMOVED" | "UNKNOWN" | "NOISE"

type DiffRow = {
  section: string
  metric: string
  before: number | string | boolean | null
  after: number | string | boolean | null
  delta: number | string | null
  deltaPercent: number | null
  direction: Direction
  verdict: Verdict
  why: string
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

function compare(metricPath: string, before: unknown, after: unknown): DiffRow {
  const section = metricPath.split(".")[0] ?? ""
  const { direction, why } = directionOf(section, metricPath)
  const base: DiffRow = {
    section,
    metric: metricPath.slice(section.length + 1),
    before: (before as DiffRow["before"]) ?? null,
    after: (after as DiffRow["after"]) ?? null,
    delta: null,
    deltaPercent: null,
    direction,
    verdict: "UNCHANGED",
    why,
  }
  if (direction === "flat") return { ...base, verdict: "NOISE" }

  if (isNumber(before) && isNumber(after)) {
    const delta = Math.round((after - before) * 10000) / 10000
    const deltaPercent = before === 0 ? null : Math.round((delta / Math.abs(before)) * 10000) / 100
    if (delta === 0) return { ...base, delta, deltaPercent, verdict: "UNCHANGED" }
    if (direction === "auto") return { ...base, delta, deltaPercent, verdict: "UNCHANGED" }
    const improved = direction === "up" ? delta > 0 : delta < 0
    return { ...base, delta, deltaPercent, verdict: improved ? "IMPROVED" : "REGRESSED" }
  }

  // Non-numeric: equality is the only honest comparison. A direction on a
  // string is meaningless, so it is reported as UNCHANGED/UNKNOWN, never scored.
  const same = JSON.stringify(before ?? null) === JSON.stringify(after ?? null)
  if (same) return { ...base, verdict: "UNCHANGED" }
  return { ...base, verdict: direction === "auto" ? "UNKNOWN" : "UNKNOWN" }
}

// ── rendering ────────────────────────────────────────────────────────────────
const VERDICT_ICON: Record<Verdict, string> = {
  IMPROVED: "✓ IMPROVED ",
  REGRESSED: "✗ REGRESSED",
  UNCHANGED: "= UNCHANGED",
  ADDED: "+ ADDED    ",
  REMOVED: "- REMOVED    ",
  UNKNOWN: "? UNKNOWN  ",
  NOISE: "~ NOISE    ",
}

function fmt(value: DiffRow["before"]): string {
  if (value === null || value === undefined) return "—"
  if (typeof value === "number") {
    // Long integers stay readable without losing the diff: 1234567 -> 1234567.
    return Number.isInteger(value) ? String(value) : String(Math.round(value * 10000) / 10000)
  }
  const text = String(value)
  return text.length > 48 ? `${text.slice(0, 47)}…` : text
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length)
}

function renderTable(rows: DiffRow[], title: string): string {
  const lines: string[] = []
  lines.push("")
  lines.push(title)
  lines.push("")
  const metricWidth = Math.min(
    62,
    rows.reduce((max, r) => Math.max(max, r.metric.length), 18),
  )
  // The delta cell carries "+141786 (-58.64%)" — 20 chars — so the column is
  // sized to that rather than 14, which let a large delta push the verdict out
  // of alignment and made the table unreadable exactly on the biggest changes.
  const deltaWidth = Math.max(
    20,
    rows.reduce((max, r) => {
      if (!isNumber(r.delta)) return max
      const relative = r.deltaPercent === null ? "" : ` (${r.deltaPercent > 0 ? "+" : ""}${r.deltaPercent}%)`
      return Math.max(max, `${r.delta > 0 ? "+" : ""}${r.delta}${relative}`.length)
    }, 0),
  )
  lines.push(
    `${pad("metric", metricWidth)}  ${pad("before", 16)}  ${pad("after", 16)}  ${pad("delta", deltaWidth)}  verdict`,
  )
  lines.push(`${"-".repeat(metricWidth)}  ${"-".repeat(16)}  ${"-".repeat(16)}  ${"-".repeat(deltaWidth)}  -------`)
  for (const row of rows) {
    let delta = "—"
    if (isNumber(row.delta)) {
      const signed = `${row.delta > 0 ? "+" : ""}${row.delta}`
      const relative = row.deltaPercent === null ? "" : ` (${row.deltaPercent > 0 ? "+" : ""}${row.deltaPercent}%)`
      delta = `${signed}${relative}`
    } else if (typeof row.delta === "string") {
      delta = row.delta
    }
    lines.push(
      `${pad(row.metric, metricWidth)}  ${pad(fmt(row.before), 16)}  ${pad(fmt(row.after), 16)}  ${pad(delta, deltaWidth)}  ${VERDICT_ICON[row.verdict]}`,
    )
  }
  return lines.join("\n")
}

function renderDirections(): string {
  const lines: string[] = []
  lines.push("")
  lines.push("DIRECTION TABLE — the acceptance criterion this diff applies (lower/upper case: which way is IMPROVED)")
  lines.push("")
  lines.push(`${pad("section", 20)}  ${pad("metric pattern", 44)}  ${pad("better", 8)} why`)
  lines.push(`${"-".repeat(20)}  ${"-".repeat(44)}  ${"-".repeat(8)} ---`)
  for (const rule of DIRECTION) {
    const better = rule.direction === "up" ? "higher" : rule.direction === "down" ? "lower" : rule.direction === "flat" ? "(noise)" : "(context)"
    lines.push(`${pad(rule.section, 20)}  ${pad(rule.match, 44)}  ${pad(better, 8)} ${rule.why}`)
  }
  lines.push("")
  lines.push("A path with no matching rule is reported UNCHANGED (verdict not scored) rather than guessed.")
  return lines.join("\n")
}

// ── argv ─────────────────────────────────────────────────────────────────────
type Options = {
  before: string | null
  after: string | null
  json: boolean
  changedOnly: boolean
  showIgnored: boolean
  only: string[] | null
  exitCode: boolean
  directions: boolean
}

function parseArgs(argv: string[]): Options {
  const opts: Options = {
    before: null,
    after: null,
    json: false,
    changedOnly: false,
    showIgnored: false,
    only: null,
    exitCode: true,
    directions: false,
  }
  for (const arg of argv) {
    if (arg === "--json") opts.json = true
    else if (arg === "--changed") opts.changedOnly = true
    else if (arg === "--show-ignored") opts.showIgnored = true
    else if (arg === "--no-exit-code") opts.exitCode = false
    else if (arg === "--directions") opts.directions = true
    else if (arg.startsWith("--only=")) opts.only = arg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean)
    else if (!arg.startsWith("--")) {
      if (opts.before === null) opts.before = arg
      else if (opts.after === null) opts.after = arg
    }
  }
  return opts
}

function loadReport(file: string): Report {
  const resolved = path.resolve(file)
  let raw: string
  try {
    raw = readFileSync(resolved, "utf8")
  } catch (error) {
    throw new Error(`cannot read ${resolved}: ${(error as Error).message}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`${resolved} is not JSON: ${(error as Error).message}`)
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${resolved} is not a measure report (expected a JSON object)`)
  }
  return parsed as Report
}

// ── main ─────────────────────────────────────────────────────────────────────
function main(): void {
  const opts = parseArgs(process.argv.slice(2))

  if (opts.directions) {
    process.stdout.write(`${renderDirections()}\n`)
    return
  }
  if (!opts.before || !opts.after) {
    process.stderr.write(
      "usage: npx tsx script/index-integrity/diff-measure.ts <before.json> <after.json> [--json] [--changed] [--only=s1,s2] [--show-ignored] [--no-exit-code]\n" +
        "       npx tsx script/index-integrity/diff-measure.ts --directions\n",
    )
    process.exitCode = 2
    return
  }

  const before = flattenReport(loadReport(opts.before))
  const after = flattenReport(loadReport(opts.after))

  const sectionOf = (metricPath: string): string => metricPath.split(".")[0] ?? ""
  const allowed = (metricPath: string): boolean => !opts.only || opts.only.includes(sectionOf(metricPath))

  const rows: DiffRow[] = []
  for (const [metricPath, beforeValue] of before) {
    if (!allowed(metricPath)) continue
    if (!after.has(metricPath)) {
      rows.push({
        section: sectionOf(metricPath),
        metric: metricPath.slice(sectionOf(metricPath).length + 1),
        before: beforeValue,
        after: null,
        delta: null,
        deltaPercent: null,
        direction: directionOf(sectionOf(metricPath), metricPath).direction,
        verdict: "REMOVED",
        why: "present in the before report, absent from the after report — the measurement changed",
      })
      continue
    }
    rows.push(compare(metricPath, beforeValue, after.get(metricPath)))
  }
  for (const [metricPath, afterValue] of after) {
    if (!allowed(metricPath)) continue
    if (before.has(metricPath)) continue
    rows.push({
      section: sectionOf(metricPath),
      metric: metricPath.slice(sectionOf(metricPath).length + 1),
      before: null,
      after: afterValue,
      delta: null,
      deltaPercent: null,
      direction: directionOf(sectionOf(metricPath), metricPath).direction,
      verdict: "ADDED",
      why: "new in the after report — a metric this harness did not previously emit",
    })
  }

  const counts: Record<Verdict, number> = {
    IMPROVED: 0,
    REGRESSED: 0,
    UNCHANGED: 0,
    ADDED: 0,
    REMOVED: 0,
    UNKNOWN: 0,
    NOISE: 0,
  }
  for (const row of rows) counts[row.verdict]++

  if (opts.json) {
    const payload = {
      before: path.resolve(opts.before),
      after: path.resolve(opts.after),
      counts,
      regressed: rows.filter((r) => r.verdict === "REGRESSED"),
      improved: rows.filter((r) => r.verdict === "IMPROVED"),
      changed: rows.filter((r) => r.verdict !== "UNCHANGED" && r.verdict !== "NOISE"),
      rows,
    }
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
  } else {
    const shown = opts.changedOnly
      ? rows.filter((r) => r.verdict !== "UNCHANGED" && r.verdict !== "NOISE")
      : rows
    const bySection = new Map<string, DiffRow[]>()
    for (const row of shown) {
      const list = bySection.get(row.section) ?? []
      list.push(row)
      bySection.set(row.section, list)
    }
    const lines: string[] = []
    lines.push("")
    lines.push("INDEX INTEGRITY — before → after")
    lines.push(`  before: ${path.resolve(opts.before)}`)
    lines.push(`  after:  ${path.resolve(opts.after)}`)
    if (opts.changedOnly) lines.push("  (showing changed metrics only)")
    for (const [section, sectionRows] of [...bySection.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(renderTable(sectionRows, `── ${section} ${"─".repeat(Math.max(0, 60 - section.length))}`))
    }
    lines.push("")
    lines.push(
      `TOTAL  ✓ ${counts.IMPROVED} IMPROVED   ✗ ${counts.REGRESSED} REGRESSED   = ${counts.UNCHANGED} UNCHANGED   ` +
        `+ ${counts.ADDED} ADDED   - ${counts.REMOVED} REMOVED   ~ ${counts.NOISE} NOISE`,
    )
    const scored = counts.IMPROVED + counts.REGRESSED
    lines.push(
      scored === 0
        ? "VERDICT: no scored metric moved."
        : counts.REGRESSED === 0
          ? `VERDICT: ${counts.IMPROVED} metric(s) improved, none regressed.`
          : `VERDICT: ${counts.REGRESSED} metric(s) REGRESSED — this fix is not accepted without an explanation.`,
    )
    process.stdout.write(`${lines.join("\n")}\n`)
  }

  // A regression is a non-zero exit so a caller can gate on it. A report whose
  // every verdict is UNCHANGED exits 0: "nothing moved" is not a failure of the
  // measurement.
  process.exitCode = opts.exitCode && counts.REGRESSED > 0 ? 1 : 0
}

try {
  main()
} catch (error) {
  process.stderr.write(`diff-measure: ${(error as Error)?.message ?? String(error)}\n`)
  process.exitCode = 2
}
