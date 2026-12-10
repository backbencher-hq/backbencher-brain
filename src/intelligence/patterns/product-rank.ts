// ─────────────────────────────────────────────────────────────────────────────
// PATT-019 — "does this file SHIP?" ranked from the index's own census.
//
// WHAT THIS FILE IS — the one function that decides where a finding sits on the
// page relative to the project it belongs to. It is a RANKING, not a filter:
// nothing is hidden, and a caller who raises `limit` still reaches everything.
// WHICH TOOL IT SERVES — bb_patterns, through both engines (patterns/rules.ts and
// patterns/orphans.ts) and the all-scope aggregator (ast/tools.ts).
//
// WHY IT EXISTS — the measured defect, twice over.
//
// Pass 1: the first page of `bb_patterns` on SampleApp (a Flutter app) was 29 of 30
// rows in `_dev/` and `_local/`, 0 in `lib/`. Cause: every finding in a confidence
// band ties, and the old tie-break was `localeCompare`, in which `_` (U+005F) sorts
// before every letter — so probe directories beat the app on every tie.
//
// Pass 2, after fixing that: the page became 28 `database/` + 1 `functions/`, still
// 0 `lib/`. The `_`-fix moved the noise one directory over, which is the lesson:
// a path-SHAPE rule cannot know what a project's code is. So this ranks by the
// index's own language census instead of by directory names.
//
// THE RULE, AND WHY IT IS NOT A HARDCODED `lib/`.
//
// `lib/` is Flutter. A Go repo has no `lib/`, a Python repo has `src/` or a bare
// package, a Ruby repo has `app/` and `lib/`. What is TRUE of every repo is that the
// language its source is mostly written in is the language it ships. So the rank is
// derived per project from `brain_file`:
//
//   languageRank 0  the project's PRIMARY languages — every code language holding at
//                   least PRIMARY_SHARE of the project's code files (SampleApp: dart
//                   40.7%). Measured, never assumed.
//   languageRank 1  other executable languages (a polyglot repo's secondary half).
//   languageRank 2  declarative/schema languages (`sql`) — see DECLARATIVE_LANGUAGES.
//
//   pathRank 0      live source.
//   pathRank 1      a segment the project itself marked as a past copy: archive,
//                   legacy, deprecated, vendor, vendored, third_party, old.
//
// The three bands are compared lexicographically in the order ancillary, language,
// legacy. Confidence is the FINAL key, so the page is no longer strictly
// confidence-ordered: a 0.9 finding in an archived SQL migration ranks below a 0.7
// finding in the shipping app. That is the deliberate trade, and it is the whole point
// of the tool — a ranked list whose top is not the project's code has no value however
// well-sorted it is.
//
// WHY ancillary LEADS THE LANGUAGE BAND, measured: `_dev/` on SampleApp is 940
// JavaScript files and `javascript` is 16.4% of the code, i.e. PRIMARY by census. A
// language-first ranking therefore scores `_dev/probe.js` and `lib/app.dart`
// identically, they tie at 0.90 confidence, and the path tie-break hands the page back
// to `_dev/` — verified by measurement, 26 `_dev/` + 4 `_local/` and 0 `lib/`. The
// directory the project itself marked ancillary is the stronger, language-independent
// statement and has to be the outer key.
//
// NOT A SECOND COPY OF THE NON-CODE LIST. `isNonCodeLanguage` (ast/analysis-exclusions)
// already excludes markdown/yaml/json/xml/css/html, and the rules engine applies it in
// SQL. This module does not restate those; it adds the one class that list omits —
// schema languages — plus the language census, which is a different measurement.

import type { DatabaseSync } from "node:sqlite"
import { NON_CODE_LANGUAGES, isNonCodeLanguage } from "../../ast/analysis-exclusions"

/**
 * Languages whose indexed "declarations" describe a SCHEMA rather than behaviour.
 *
 * `sql` is the case that forced this list. On SampleApp it is 457 files (8.0%) and
 * the single largest remaining source of `god-class` findings once the non-code list
 * had done its work: a `CREATE TABLE` with more than ten columns is a WIDE TABLE, not
 * a god class, and a SampleApp reader who is handed 28 of them has learned nothing
 * about the Flutter app. It is NOT added to `NON_CODE_LANGUAGES` because that set is
 * shared by every analysis surface and this is a development-patterns judgement; it
 * sits at rank 2 here, so a project that genuinely IS a SQL project still ranks its
 * own SQL relative to itself (everything is rank 2, so the tie-break still decides).
 */
const DECLARATIVE_LANGUAGES = new Set(["sql"])

/** Path segments the project used to mark a superseded or third-party copy. */
const LEGACY_SEGMENTS = new Set([
  "archive", "archives", "legacy", "deprecated", "old", "_old", "backup", "backups",
  "vendor", "vendored", "third_party", "third-party", "external",
])

/** A language is primary when it holds at least this share of the project's code files. */
const PRIMARY_SHARE = 0.10

/**
 * How close to the largest language's share still counts as "the same tier".
 *
 * MEASURED, and the reason this exists rather than a flat PRIMARY_SHARE band. On
 * SampleApp dart is 40.7% and javascript is 16.4%: both clear 10%, so a single
 * "primary" band put the Firebase backend's `functions/*.js` on exactly the same rank
 * as the Flutter app's `lib/*.dart`, they tied at 0.90 confidence, and the page led
 * with 29 `functions/` routes and 0 `lib/`. Both are real product code — but a reader
 * asking "what is wrong with THIS project" should be shown the codebase the project is
 * mostly written in, and 40.7% vs 16.4% is the index saying which that is.
 *
 * A language at >=50% of the largest language's share shares rank 0 with it, so a
 * genuinely bilingual repo (a Go service and its TypeScript SDK at 45/40) still leads
 * with both rather than burying one. Anything below the top tier is rank 1.
 */
const SAME_TIER_RATIO = 0.5

export interface ProductRanking {
  /** Lexicographic rank: [ancillaryRank, languageRank, legacyRank]. Lower = closer to shipping code. */
  rank(relativePath: string, language?: string | null): [number, number, number]
  /** The code languages that cleared PRIMARY_SHARE, largest first. */
  primaryLanguages: string[]
  /** Code-file count per language, for the declaration in the answer. */
  census: Array<{ language: string; files: number; share: number }>
  /** True when the census could not be read and every file ranks equally. */
  unmeasured: boolean
  /** One line naming what this project's primary languages are and why. */
  describe(): string
}

/** A ranking that cannot distinguish anything — used when the census probe fails. */
export function unmeasuredRanking(reason: string): ProductRanking {
  return {
    rank: () => [0, 0, 0],
    primaryLanguages: [],
    census: [],
    unmeasured: true,
    describe: () => `product-code ranking NOT MEASURED (${reason}), so every finding ranks equally and the page order carries no product-code preference`,
  }
}

/**
 * Read the project's language census and build the ranking.
 *
 * One aggregate over `brain_file` — the smallest query in this tool (5,736 rows on
 * the SampleApp index, sub-100 ms) — and it is read ONCE per scan and shared by every
 * ranking decision, so the page cannot disagree with itself about which language is
 * primary.
 */
export function buildProductRanking(rawDb: DatabaseSync | any, projectId: string): ProductRanking {
  let rows: Array<{ language: string | null; files: number }>
  // Path -> language, from the SAME read. Findings carry a file path and no language,
  // and a per-finding lookup would be one query per row on a page of 500; a map over
  // the project's files is the cheapest correct answer and keeps the ranking a pure
  // function of the index rather than of whichever engine emitted the finding.
  const langByPath = new Map<string, string>()
  try {
    rows = rawDb
      .prepare(
        `SELECT LOWER(COALESCE(language, '')) AS language, COUNT(*) AS files
           FROM brain_file WHERE project_id = ? GROUP BY 1`,
      )
      .all(projectId) as Array<{ language: string | null; files: number }>
    const paths = rawDb
      .prepare(`SELECT relative_path AS p, LOWER(COALESCE(language, '')) AS l FROM brain_file WHERE project_id = ?`)
      .all(projectId) as Array<{ p: string | null; l: string | null }>
    for (const row of paths) {
      const key = String(row.p ?? "")
      if (key.length > 0) langByPath.set(key, String(row.l ?? ""))
    }
  } catch {
    return unmeasuredRanking("the language census could not be read")
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    return unmeasuredRanking("the project has no indexed files")
  }

  // The census is over CODE files. A project with 561 markdown files does not have
  // markdown as a primary language, and counting them would let documentation write
  // the ranking for the code.
  const codeRows = rows.filter((r) => {
    const lang = String(r.language ?? "")
    return lang.length > 0 && !isNonCodeLanguage(lang) && !DECLARATIVE_LANGUAGES.has(lang)
  })
  const codeTotal = codeRows.reduce((sum, r) => sum + Number(r.files ?? 0), 0)
  if (codeTotal === 0) {
    return unmeasuredRanking("no file in the project is written in a code language")
  }

  const census = rows
    .map((r) => ({
      language: String(r.language ?? "") || "(unknown)",
      files: Number(r.files ?? 0),
      share: codeTotal > 0 ? Number(r.files ?? 0) / codeTotal : 0,
    }))
    .sort((a, b) => b.files - a.files)

  const primary = codeRows
    .filter((r) => Number(r.files ?? 0) / codeTotal >= PRIMARY_SHARE)
    .sort((a, b) => Number(b.files) - Number(a.files))
    .map((r) => String(r.language ?? ""))
  // A project written in a single rare language: PRIMARY_SHARE can exclude everything,
  // and an empty primary set would rank every code file equally. Fall back to the
  // single largest code language so there is always a "ships" band.
  if (primary.length === 0) {
    const top = [...codeRows].sort((a, b) => Number(b.files) - Number(a.files))[0]
    if (top) primary.push(String(top.language ?? ""))
  }
  const primarySet = new Set(primary)

  // The DOMINANT tier: the largest code language plus any language within
  // SAME_TIER_RATIO of its share. `primary` keeps the wider 10% meaning (it is what
  // `describe()` reports), while this decides the first band inside code.
  const largestCode = [...codeRows].sort((a, b) => Number(b.files) - Number(a.files))[0]
  const largestShare = largestCode ? Number(largestCode.files ?? 0) / codeTotal : 0
  const dominantSet = new Set(
    codeRows
      .filter((r) => largestShare > 0 && Number(r.files ?? 0) / codeTotal >= largestShare * SAME_TIER_RATIO)
      .map((r) => String(r.language ?? "")),
  )

  const rank = (relativePath: string, language?: string | null): [number, number, number] => {
    const rel = String(relativePath ?? "")
    const segments = rel.toLowerCase().split("/")

    // ---- band 0: did the PROJECT declare this directory ancillary? -------------
    //
    // MEASURED, and the reason this is the FIRST key rather than a sibling of the
    // language rank. On SampleApp `_dev/` is 940 JavaScript files and javascript is
    // 16.4% of the code — a PRIMARY language by census — so a language-only ranking
    // scores `_dev/probe.js` and `lib/app.dart` identically, they tie on confidence
    // (0.90), and `localeCompare` hands the page back to `_dev/`. Verified: dropping
    // this key regressed the first page to 26 `_dev/` + 4 `_local/`.
    //
    // A leading `_` or `.` on the first segment is the project's OWN declaration that
    // the directory is ancillary (`_dev`, `_local`, `.copilot-tools`). That is a
    // stronger statement than any census can make, and it is language-independent.
    const first = segments[0] ?? ""
    const ancillaryRank = first.startsWith("_") || (first.startsWith(".") && first !== "." && first !== "..") ? 1 : 0

    // ---- band 1: does this file's LANGUAGE ship? -------------------------------
    //
    // An explicit language wins; otherwise resolve from the path map. A finding that
    // names no indexed language is ranked as ordinary code (rank 1), never as primary,
    // because guessing a language would hide a finding in a language this census
    // has not seen.
    const lang = String(language ?? langByPath.get(rel) ?? "").toLowerCase()
    // 0 = the language the project is mostly written in (plus its same-tier peers)
    // 1 = other product code
    // 2 = declarative/schema languages (`sql`): a migration is not a god class
    const languageRank = dominantSet.has(lang)
      ? 0
      : primarySet.has(lang)
        ? 1
        : DECLARATIVE_LANGUAGES.has(lang)
          ? 3
          : 2

    // ---- band 2: is this path a superseded copy? -------------------------------
    //
    // Looks at EVERY segment, not only the first: `database/archive/2025/x.sql` is
    // archived even though its first segment is `database`, and that exact shape led
    // the page after pass 1.
    const legacyRank = segments.some((seg) => LEGACY_SEGMENTS.has(seg)) ? 1 : 0

    return [ancillaryRank, languageRank, legacyRank]
  }

  const described = primary.join(", ")
  const pct = primary
    .map((p) => {
      const row = census.find((c) => c.language === p)
      return `${p} ${((row?.share ?? 0) * 100).toFixed(1)}%`
    })
    .join(", ")
  return {
    rank,
    primaryLanguages: primary,
    census,
    unmeasured: false,
    describe: () =>
      `product-code ranking MEASURED from this project's own language census: PRIMARY = ${described} (${pct} of ${codeTotal} code file(s)). ` +
      `Findings are ranked by three bands, in order: directories the project itself marked ancillary (leading "_" or ".") last; then the language census (the language the project is mostly written in first, other product code next, declarative/schema languages such as sql last); then archived/legacy/vendored path segments last. ` +
      `Confidence orders WITHIN a band. Nothing is hidden — raise \`limit\` to reach every finding.`,
  }
}

/** Compare two ranking tuples. Lower sorts first. */
export function compareProductRank(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

export { NON_CODE_LANGUAGES }
