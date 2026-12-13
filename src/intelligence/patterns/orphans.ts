// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the canonical orphan-detection engine: it decides which
// symbols and files have no recorded consumer, derives each finding's confidence
// from the evidence classes it could actually consult, and accounts for every
// candidate it suppressed and every usage row it refused to believe.
// WHICH TOOL IT SERVES — bb_patterns (read, requiresIndex true, modes: orphaned, all);
//   the `all` scope reaches it through PatternBrainTools.detectPatterns.
// WHY IT IS SHAPED THIS WAY — the index is the evidence: a finding must name what
//   the index does and does not record, so confidence is derived (never a per-rule
//   constant), a rejected edge is counted rather than hidden, and the census is
//   aggregated separately from the page so a bounded answer still reports the whole.
//   It opens the database byte-read-only: a read tool must not mutate the index.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_patterns.md, docs/BB_PATTERNS.md,
//   validation/tools/bb_patterns/**; gates: `bun run script/verify-patterns.ts`,
//   `bun run script/m13/verify-patterns-orphans.ts`,
//   `bun run script/m64/verify-patterns-evidence-gate.ts`.
// EDIT TOGETHER WHEN THIS FILE CHANGES — rules.ts (shares the non-code language
//   exclusion), src/ast/tools.ts (the all-scope aggregator), the curated guide, and
//   the gates named above.
// CONTRACTS IT MUST NOT BREAK — byte-read-only reads, evidence-derived confidence in
//   [0.30,0.70] for symbols and [0.30,0.55] for files, self-loop/inferred/low-confidence
//   rows are never usage, every suppression counted in summary.suppressedByReason, and
//   the census (candidatesTotal) is independent of the page (maxResults).
//
// THE IMPORT-EVIDENCE RULE (W14), stated once and in full:
//
//   A symbol declared in a file that is the target of a resolved-or-resolvable import
//   from another file is NOT orphaned, when THAT importer also NAMES the declaration.
//
// It matters because a module import names a FILE, not a declaration. The engine's
// file channel can only conclude "some other file imports this module", which proves
// the module was reached and nothing about a named export: using it at symbol
// granularity would suppress every export of every imported module. So the symbol
// channel is separate and additive, and every one of its clauses REFUSES a weaker
// claim (name declared once here, once project-wide, not also declared by the
// importer, exactly one imported module may declare it, and it must be this file).
// The maps come from `brain_import` — whose `file_id` is the importer on 33,047 of
// 33,047 rows, where the relationship row's `source_symbol_id` is set on 91 — and
// from ALL symbol types, not the six the report ranks, because a `const`, a class
// field or a type alias is a legitimate import target.
//
// WHAT IT CANNOT DECIDE, and does not report as decided:
//   · a symbol reached only through a DEFAULT or NAMESPACE binding
//     (`import * as ns`, `const { X } = await import("./m")`) whose importer names an
//     ALIAS: a NUL-keyed row carries the module PATH in `imported_name` (GAP1b), so no
//     bound declaration name survives to match on. Those symbols stay candidates.
//   · a symbol used only via dynamic dispatch, reflection, a string lookup, or a
//     re-export that this engine's path-walk cannot reconstruct.
//   · a name imported under an alias whose local spelling differs from the
//     declaration, when the importer never names the declaration root.
// The residual rate is MEASURED rather than assumed — see the probe below.
// ─────────────────────────────────────────────────────────────────────────────

import { BrainDatabase } from "../../brain/database"
import { AnalysisExclusions, isNonCodeLanguage, NON_CODE_LANGUAGES } from "../../ast/analysis-exclusions"
import type { ProjectID } from "../../project/schema"
import type { OrphanOptions, PatternFinding, PatternReport } from "../contracts"
import { makeProvenance } from "../evidence"
import { isMinifiedOrVendorAsset } from "../../ast/analysis-exclusions"
import { classifyFrameworkEntryPoint, describeFrameworkConventions } from "./framework-entry-points"

const ENGINE = "orphans@intelligence"

/**
 * PATT-016: the threshold at which a language's call-resolution rate is reported as a
 * LIMITATION rather than as a statistic.
 *
 * Below this rate an orphan census is not trustworthy: the finding and the missed
 * reference are the same observation ("no inbound edge"), so the tool cannot tell a
 * dead symbol from one it failed to resolve. Measured on the reference SampleApp index:
 * tsx 12.5%, javascript 22.1%, typescript 33.6% sit below it; dart 46.5%, python 41.1%,
 * sql 95.6% sit above. 50% is deliberately generous — it names roughly the languages
 * where MOST references fail, not the ones where a minority do.
 */
const WEAK_RESOLUTION_RATE = 0.5
/** A language needs this many usage edges before its rate is worth reporting. */
const WEAK_RESOLUTION_MIN_ROWS = 100

// Relationship types that can express "somebody uses this symbol".
//
// Membership here is NECESSARY BUT NOT SUFFICIENT. A row of one of these types
// is treated as evidence of a consumer only if it also passes the evidence
// quality gate below. The previous revision decided on the type alone, which
// meant an `overrides` row produced by a name guess was accepted as proof.
//
// Three kinds in this set have the depended-on symbol as their TARGET, because an
// unlisted kind is not a conservative omission here — it manufactures dead code. `renders` targets the
// rendered component, `decorates` targets the decorator (source is the decorated declaration), and
// `mixes_in` targets the mixin; without them a component used only by JSX, a decorator used only by
// decorators, and a mixin used only by a `with` clause all read as orphans. `part_of` is deliberately
// NOT here: its target is a compilation unit named by a Dart directive, not a symbol somebody uses.
const USAGE_TYPES = ["calls", "instantiates", "extends", "implements", "uses", "references", "imports", "overrides", "renders", "decorates", "mixes_in"]

/**
 * The separator several analyzers use to join a BINDING CHAIN into one
 * `target_external`. U+0000 is the project's binding separator (see
 * `ast/types.ts` `BINDING_SEP` and the long rationale in `real-dart-analyzer.ts`:
 * a local read spells as `<callable>\u0000<name>`), so a compound reference is a
 * documented row shape, not a malformed value. Only the BINDING (last) segment is
 * a reference site; the first is the enclosing scope. See `referenceSegments`.
 */
const BINDING_SEPARATOR = "\u0000"

// ---- evidence quality gate ------------------------------------------------
//
// A resolved target is necessary but not sufficient. The index publishes an
// evidence class and a confidence per edge, and a meaningful share of rows
// assert something that is not evidence of a CONSUMER. Measured on real
// corpora with the current analyzers, over every resolved edge:
//
//   type          edges   selfLoop   inferred   conf<0.7   all-clean
//   calls         12182       2.8%       0.0%       0.0%      97.2%
//   uses           3086       1.2%       0.0%       0.0%      98.8%
//   references     2057       0.7%       0.1%       0.0%      99.2%
//   instantiates    664       0.0%       0.0%       0.0%     100.0%
//   extends           2       0.0%       0.0%       0.0%     100.0%
//   implements      180       0.6%       0.0%       0.0%      99.4%
//   overrides        48      87.5%     93.8%      93.8%       2.1%   <- rake
//   overrides         1     100.0%    100.0%     100.0%       0.0%   <- ripgrep
//
// Three defects, all of which the old type-only test accepted:
//
//   1. SELF-LOOPS. source_symbol_id == target_symbol_id asserts that a symbol
//      is a consumer of ITSELF. The concrete case on rake is `test_files=` and
//      `ruby_version` in lib/rake/testtask.rb, each with an `overrides` edge
//      to itself and metadata
//        reasonCode "first-parent-guess", evidenceClass "inferred", confidence 0.5
//      A self-edge cannot be a consumer of anything.
//
//   2. INFERENCES. evidenceClass "inferred" marks a heuristic tier. The
//      upstream review (60eb13ef) measures that tier at 65.2% wrong on real
//      Kotlin and records that it "has NO oracle", because a per-file oracle
//      cannot adjudicate a guess that fires precisely when the declaring
//      ancestor is out of file. Those rows are not explained; they are filed
//      under a different counter, so they never surface as a failure.
//
//   3. LOW CONFIDENCE. Rows published below 0.7 are the guess tier for this
//      index; 0.5 is the default the guess tier emits.
//
// The gate is stated once, on the row's own evidence, rather than as a
// per-type exception list. That is deliberate: a list of types that "happen to
// be sound" is the same shape of decision that produced a second, weaker copy
// of the import-stem rule and the six-symbol-type file map, and both were
// wrong. The gate is also self-correcting — an analyzer that starts publishing
// sound `overrides` rows automatically contributes them again, with no change to
// this file.
//
// What this costs: on rake, 2.1% of `overrides` rows survive, so a small number
// of symbols that a guess suppressed become candidates again. That is the
// correct direction of error. The exposure is counted and reported in
// summary.suppressedByReason and in every affected finding's evidence, so the
// number of candidates a guess is keeping out of the report is never invisible.
const MIN_EDGE_CONFIDENCE = 0.7
const SELF_LOOP_EXCLUDED = "selfLoop"
const INFERRED_EXCLUDED = "inferred"
const LOW_CONFIDENCE_EXCLUDED = "lowConfidence"

// Explicitly NOT usage. `contains` is the indexer's own ownership bookkeeping
// (a file or class contains a member) and `exports` is a module offering a
// symbol; neither is a consumer. The previous oracle in the corpus probe
// accidentally included both and reported that 86% of orphan candidates were
// "provably still used", which is an artifact of counting the indexer's own
// bookkeeping as a consumer — see the fixture corpus (bb_patterns/probes/probe-p9).
const NON_USAGE_TYPES = ["contains", "exports"]

// The symbol types the orphan rules report on. This set is the REPORTING scope
// only. It is deliberately NOT the scope used to decide whether a file is
// referenced — that decision needs every symbol type, because a module-level
// `const` or a class field is a perfectly good cross-file usage edge and the
// previous revision looked both endpoints of an edge up in a map built from
// these six types alone, discarding 35,835 of 46,730 real edges (76.7%).
const REPORTED_SYMBOL_TYPES = new Set(["function", "method", "class", "interface", "struct", "enum"])
const CLASS_LIKE_TYPES = new Set(["class", "interface", "struct", "enum"])

// Languages whose indexed "symbols" are structural keys, not executable
// declarations, live in analysis-exclusions.NON_CODE_LANGUAGES and are shared
// with the anti-pattern rules. This engine used to carry its own list while the
// rules branch excluded none of these languages at all, and its top-ranked
// god-class finding on a real index was a JSON file's members. One definition,
// because a second, weaker copy of a language rule is exactly how the qualified
// references and the import-stem collisions went missing in the first place.
//
// These files are NOT excluded from the index, from bb_search, or from
// orphaned_file detection. Only their individual symbols stop being
// code-rule candidates.

// Project manifests and build manifests. These are read by tooling, not
// imported by source, so a directory-aware import match cannot clear them and
// they must never be offered as dead code. `package.json` is the concrete case:
// it was previously "protected" only because some module imported
// `../package.json`, which is the stem heuristic accidentally doing the right
// thing for the wrong reason.
const MANIFEST_FILENAMES = new Set([
  "package.json", "package-lock.json", "tsconfig.json", "jsconfig.json", "composer.json",
  "composer.lock", "gemfile", "gemfile.lock", "rakefile", "gemfile",
  "cargo.toml", "cargo.lock", "go.mod", "go.sum", "requirements.txt", "pipfile",
  "pyproject.toml", "setup.py", "setup.cfg", "pom.xml", "build.gradle",
  "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "mix.exs",
  "pubspec.yaml", "pubspec.lock", "cabal.project", "stack.yaml", "shard.yml",
  "dune-project", "dune", "makefile", "justfile", "dockerfile", "cmakelists.txt",
  "deno.json", "deno.jsonc", "bun.lockb", "pnpm-workspace.yaml",
])

// Common entry-point names. A symbol matching one of these is not reported as
// orphaned even with zero incoming edges.
const ENTRY_POINT_NAMES = new Set(["main", "__main__", "start", "run", "init", "setup", "handler", "default"])
const ENTRY_POINT_SUFFIXES = ["Handler", "Controller", "Middleware", "Route", "Routes", "Command", "Plugin"]

// File basenames that are entry points by convention.
const ENTRY_POINT_FILE_STEMS = new Set(["index", "main", "app", "mod"])

// --- string helpers. No regex anywhere in this file: every one of these is
// index arithmetic, and a regex here would be a second, weaker copy of a rule
// that the indexer already applied when it stored the row.

/** "src/a/b.ts" -> "b". Extension removed by finding the last "." in the
 *  basename only, so a dotted directory name cannot be mistaken for one. */
function stemOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf("/")
  const base = slash >= 0 ? relativePath.slice(slash + 1) : relativePath
  const dot = base.lastIndexOf(".")
  return dot > 0 ? base.slice(0, dot) : base
}

function baseNameOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf("/")
  return slash >= 0 ? relativePath.slice(slash + 1) : relativePath
}

/** The tail of a reference: after the last colon, then after the last dot.
 *
 *  The leaf is the name a cross-file reference is ABOUT on either kind of
 *  relationship row, so a qualified reference ("com.example.Service", "Mod.fn")
 *  can still match a stored bare name. Two passes consume it — the usage
 *  aggregate's `target_external` channel and the resolver — so it lives here
 *  rather than inside either of them. */
function leafName(value: string): string {
  const afterColon = value.includes(":") ? value.slice(value.lastIndexOf(":") + 1) : value
  const dot = afterColon.lastIndexOf(".")
  return dot > 0 ? afterColon.slice(dot + 1) : afterColon
}

/**
 * THE COMPOUND-REFERENCE SEPARATOR, and which END of the chain is a used name.
 *
 * A `target_external` is not always a single name. Several analyzers store a
 * BINDING CHAIN, joined with U+0000: the Dart analyzer's local-read spelling is
 * `<callable>\u0000<binding>` (documented at length in `real-dart-analyzer.ts`),
 * and closure captures, JS destructuring and module-dependency rows produce the
 * same shape. Measured on the reference SampleApp index: **56,068 distinct values
 * (122,620 rows)** contain the separator. Every one of them is exactly TWO
 * segments — the histogram has a single bucket, `{2: 72236}` over the clean rows.
 *
 * `leafName` splits on ":" and "." only, so for a compound value it returns the
 * ENTIRE string, which matches no declaration name. Those rows contributed
 * NOTHING to `usedNames`, so a symbol referenced only through a compound row was
 * reported as an orphan.
 *
 * ## WHICH END IS A REFERENCE — measured, not reasoned
 *
 * The predecessor's fix added BOTH segments. That over-clears, and the mechanism
 * is not a coefficient, it is self-suppression. Measured on the reference index
 * (`validation/tools/bb_patterns/work/probe-segment-semantics.mts`,
 * `probe-selfsuppress.mts`, `probe-localbinding.mts`):
 *
 *   · The FIRST segment is the row's OWN SOURCE SYMBOL in 68,929 of 72,236 rows
 *     (95.4%) — it is the ENCLOSING SCOPE, not a consumer. It is a name the
 *     analyzer wrote to say "the read happened inside this callable". Adding it to
 *     `usedNames` therefore records that a symbol was used *by itself*: 120 of the
 *     120 candidates the both-segments rule clears beyond the binding end are
 *     cleared by a row whose first segment IS their own name
 *     (`PlatformPage\u0000t`, `_clampLimit<NUL>...`, `localize\u0000context`).
 *     Of those 120, **82 are genuinely dead** on a word-boundary source search
 *     (`validation/tools/bb_patterns/work/disputed-verified.json`).
 *   · The LAST segment is the BINDING that was read. It is the name a call site
 *     actually spelt, so it IS evidence that something used a name — and when
 *     that name is a declaration's, the declaration was read. All 57 candidates
 *     the binding end clears are genuinely referenced at a call site
 *     (`cleared-by-last-verified.json`, 57/57).
 *   · 100% of these rows carry `metadata.localBinding = 1` — the analyzer's own
 *     stored PROOF that the row names a local binding, which
 *     `parallel-indexer.ts` states "can never name a project declaration". So the
 *     enclosing scope end is a scope by the store's own definition too.
 *
 * Therefore only the BINDING END is returned. The enclosing-callable end is scope
 * information and is never a reference site; including it made the tool report
 * 120 fewer orphans, 82 of them real dead code.
 *
 * The name a segment yields is still gated by the same CLEAN_SQL predicate and by
 * the ambiguity rule at the match site, so a binding name that several
 * declarations share clears nothing. A non-compound value returns itself as a
 * single segment, so the caller replaces `leafName(ext)` with
 * `referenceSegments(ext)` rather than special-casing.
 *
 * Returns the segments that are REFERENCE SITES — currently exactly the binding
 * end of a compound chain, or the whole value when it is not compound, each
 * reduced by `leafName`, with empties dropped.
 */
function referenceSegments(value: string): string[] {
  const parts = value.split(BINDING_SEPARATOR)
  // The binding end is the only segment that records a name somebody READ. The
  // first segment is the enclosing callable — the row's own scope, and in 95.4%
  // of rows literally the row's own source symbol. Adding it self-suppresses the
  // candidate that emitted the row (see the block comment above).
  const binding = parts[parts.length - 1]
  const leaf = leafName(binding)
  return leaf.length > 0 ? [leaf] : []
}

/**
 * A two-segment path key: "src/lsp/hub_protocol" for "src/lsp/hub_protocol.ts".
 *
 * This replaces the previous global set of import *stems*, which compared a
 * file against a bare name with no directory information at all. That matched
 * `src/utils/foo.ts` with `src/other/foo.ts` because they share a stem, and it
 * matched a local `node.ts` with Node's own `node:fs` built-in import — on a
 * 45,018-symbol repository, 185 real files were suppressed by a collision like
 * that, including Markdown docs "imported" because a same-named TypeScript file
 * was. Requiring the last two segments to agree removes both classes.
 *
 * Returns "" for a single-segment path: `import "express"` and a file called
 * `express.ts` share no path evidence, and pretending otherwise is the defect.
 */
function pathKey2(relativePathOrSpecifier: string): string {
  const segments = relativePathOrSpecifier.split("/").filter((s) => s.length > 0)
  if (segments.length < 2) return ""
  const last = segments[segments.length - 1]
  const dot = last.lastIndexOf(".")
  const lastStem = dot > 0 ? last.slice(0, dot) : last
  return segments[segments.length - 2] + "/" + lastStem
}

/**
 * Is this symbol UNREFERENCABLE BY DESIGN?
 *
 * Reported on 0.1.9: "Orphan false positives remain for bundled JS/Makefile/polyfills."
 * Each of these is real code that no in-code reference can ever point at:
 *
 *  · BUILD OUTPUT / VENDORED CODE — a bundle's identifiers are consumed by the loader,
 *    not by an import in this project. `isMinifiedOrVendorAsset` already knows the
 *    shapes (it is the same predicate the cross-language and dependency paths use, so
 *    the three cannot drift apart).
 *  · MAKEFILE / CMAKE / DOCKERFILE TARGETS — a target is invoked BY NAME from a shell,
 *    a CI file or a human, and the language has no reference construct at all. Its
 *    "symbols" are rules; none of them can have an incoming edge.
 *  · POLYFILLS AND SHIMS — loaded for their SIDE EFFECT by the runtime or the bundler
 *    entry, so nothing imports them.
 *
 * Suppressing them is the safe direction: a missed orphan leaves cleanup on the table,
 * while a false one invites an agent to delete live build config.
 */
/**
 * PATT-025 — vendored ASSET bundles the shared predicate does not recognise.
 *
 * `isMinifiedOrVendorAsset` (src/lsp) decides by path segment (`vendor`, `dist`,
 * `node_modules`, …) and by filename suffix (`.min.js`, `.bundle.js`, `.pb.go`). It
 * has no `assets` segment and no rule for an UNMINIFIED third-party bundle, which is
 * exactly what a shipped icon or map library looks like: Font Awesome 5 ships
 * `fontawesome.js` (75 KB, readable) beside `fontawesome.min.js`, and OpenLayers
 * ships `openlayers/ol.js`.
 *
 * Measured on bettercap: **1,299 symbols in 7 files under `assets/`**, of which
 * `assets/openlayers/ol.js` alone holds **1,186**. They are third-party build output
 * — the minified `ol.js` is the case the shared predicate's own comment cites as its
 * motivating example — so reporting their helpers as dead code is noise in the census.
 *
 * DECLARED, DELIBERATELY NARROW. This does NOT match `assets/` alone: a project may
 * legitimately keep hand-written product code there. It requires an asset bundle
 * under a `vendor`-ish library directory, or the known-bundle filename shapes.
 */
export function isVendoredAssetBundle(file: string | null | undefined): boolean {
  if (!file) return false
  const p = file.toLowerCase()
  if (!p.includes("/assets/")) return false
  // A third-party library directory inside assets/: assets/<lib>/...
  const after = p.slice(p.indexOf("/assets/") + 8)
  const lib = after.includes("/") ? after.slice(0, after.indexOf("/")) : ""
  if (lib.length === 0) return false
  // Bundled-library filename shapes, OR a library directory containing a .min.js
  // sibling is checked by the caller's path set; here only the name shapes.
  const base = p.split("/").pop() ?? p
  // Bundled-library BASENAMES, matched as plain suffixes rather than a regex.
  // A new regex is a defect under this campaign's policy (§6: AST/string over
  // text), and this test needs no pattern engine: each name counts only when it is
  // the whole basename or is preceded by `.` or `-`, which is exactly the `(^|[.-])`
  // the previous regex expressed.
  const BUNDLE_NAMES = ["ol.js", "all.js", "brands.js", "regular.js", "solid.js", "fontawesome.js"]
  for (const name of BUNDLE_NAMES) {
    if (base === name || base.endsWith(`.${name}`) || base.endsWith(`-${name}`)) return true
  }
  // Anything under assets/<lib>/(js|dist|build)/ is a distributable bundle tree.
  // String segments, not a pattern: split once and inspect the two follow-on parts.
  const parts = p.split("/")
  for (let i = 0; i < parts.length - 2; i++) {
    if (parts[i] !== "assets") continue
    const kind = parts[i + 2]
    if (i + 2 < parts.length - 1 && (kind === "js" || kind === "dist" || kind === "build")) {
      // The directory must be TERMINATED by a following segment (a trailing slash
      // in the path), which is what the previous regex's final `/` required.
      return true
    }
  }
  return false
}

export function isUnreferencableByDesign(file: string | null | undefined, language: string | null | undefined): boolean {
  const lang = (language ?? "").toLowerCase()
  if (lang === "make" || lang === "makefile" || lang === "cmake" || lang === "dockerfile" || lang === "just") return true
  if (!file) return false
  if (isMinifiedOrVendorAsset(file)) return true
  if (isVendoredAssetBundle(file)) return true
  const p = file.toLowerCase()
  // polyfill.js / polyfills/array.js / core-js/polyfill-entry.ts / shim.mjs
  const base = p.split("/").pop() ?? p
  if (/^(polyfills?|shims?)[.\-]/.test(base)) return true
  if (/(^|\/)(polyfills?|shims?)\.(js|mjs|cjs|ts)$/.test(p)) return true
  return false
}

function isEntryPointName(name: string): boolean {
  if (ENTRY_POINT_NAMES.has(name)) return true
  return ENTRY_POINT_SUFFIXES.some((s) => name.endsWith(s))
}

function isManifestFile(relativePath: string): boolean {
  return MANIFEST_FILENAMES.has(baseNameOf(relativePath).toLowerCase())
}

/**
 * Join a relative module specifier onto a directory the way a module resolver
 * does, collapsing "." and "..".
 *
 * Written out rather than delegated to path.posix.join because this file has no
 * filesystem import and the rule has to be byte-identical on every runtime the
 * engine runs on (bun:sqlite under Bun, better-sqlite3 under Node). Segment
 * arithmetic is also the whole rule: "." contributes nothing, ".." pops one
 * segment, anything else is appended. No regex, and no dependence on the host
 * platform's path separator.
 */
function posixJoin(dir: string, spec: string): string {
  const out: string[] = []
  for (const segment of ((dir === "" ? "" : dir + "/") + spec).split("/")) {
    if (segment === "" || segment === ".") continue
    if (segment === "..") {
      if (out.length > 0) out.pop()
      continue
    }
    out.push(segment)
  }
  return out.join("/")
}

function isNonCodeFile(language: string | null): boolean {
  return isNonCodeLanguage(language)
}

function locFor(sym: { line: number; lineEnd: number }): number {
  return sym.lineEnd > sym.line ? sym.lineEnd - sym.line : 0
}

type SymRow = {
  id: string
  name: string
  symbolType: string
  visibility: string | null
  line: number
  lineEnd: number
  file: string
  fileId: string
  language: string | null
  fileLineCount: number | null
}

type FileRow = { id: string; relativePath: string; language: string | null; lineCount: number | null }

// Strict orphan detection.
//
// Correctness model. Every clause below is a measured fix; the numbers are from
// a 9-repository corpus in the fixture corpus (bb_patterns/REVIEW-PLAN.md).
//
//   1. A symbol is "used" iff it is the target of a resolved USAGE edge, or an
//      unambiguous name-matched cross-file reference. `contains` and `exports`
//      are indexer bookkeeping and are NOT usage.
//   2. Visibility is NOT a filter. Many analyzers mark everything public.
//   3. Reported symbol types are the six below, but the file-referenced map is
//      built from ALL symbol types, because a `const`, a property, a variable or
//      a type alias is a legitimate cross-file usage edge.
//   4. Entry points are excluded by explicit name/suffix rules, and the count
//      suppressed that way is reported in summary.suppressedByRule so the
//      silence is visible.
//   5. Non-code files (markdown, yaml, json, ...) contribute no symbol
//      candidates. Their keys have no callers by construction.
//   6. A file is referenced if a resolved cross-file usage edge lands in it, or
//      an import specifier agrees with it on the last two path segments.
//
// Confidence is DERIVED FROM EVIDENCE, not a per-rule constant. It used to be a
// constant (0.6 for symbols, 0.5 for files), which made `minConfidence` a
// two-valued switch, made the sort degenerate to alphabetical path order, and
// meant the default of 0.6 silently deleted the entire orphaned_file
// rule — a rule the documentation describes and no user could reach.
/**
 * `OrphanOptions` plus the one option this engine added for its own bound.
 *
 * `timeBudgetMs` is declared here rather than on the shared `OrphanOptions` in
 * `intelligence/contracts.ts` because that contract is read by the LSP twin and
 * by every other engine, so a lane adding a field to it is a cross-scope write.
 * The structural type below is compatible with `OrphanOptions` (which is why
 * `detectOrphans` still accepts a plain one), so the field can move up into the
 * shared contract later without touching a call site.
 */
export interface OrphanScanOptions extends OrphanOptions {
  /**
   * Wall-clock ceiling for the WHOLE scan, in milliseconds. 0 (the default) means
   * no clock bound: the report is then complete over every other bound it
   * publishes. A positive value stops the scan between phases, and a report that
   * stopped early declares it in `summary.budget` and sets `provenance.truncated`,
   * because the census of a budgeted report is "at least this many in the part
   * that ran", never "this many exist".
   */
  timeBudgetMs?: number
}

export async function detectOrphans(projectId: ProjectID, options: OrphanScanOptions = {}): Promise<PatternReport> {
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const minConfidence = options.minConfidence ?? 0
  const maxResults = options.maxResults ?? 100
  const rules = new Set(options.rules ?? ["orphaned_function", "orphaned_class", "orphaned_file"])
  const includeTests = options.includeTests ?? false

  // ---- the wall-clock budget ------------------------------------------------
  //
  // A census over the whole relationship table is unbounded WORK, and work that
  // is unbounded cannot be made safe by bounding the page: `limit:2` measured
  // 126 s wall / 45 s process CPU on a 5,711-file, 980,916-relationship index,
  // past the 90 s MCP client timeout. `limit` is a page bound and stays one; this
  // is the separate bound on how much of the scan may run at all.
  //
  // The ceiling is checked BETWEEN phases, never inside a statement, because a
  // SQLite statement cannot be interrupted from here. So a budget that fires
  // yields a SAMPLE of the set, and the answer says so in three places: this
  // report's `budget` block, `provenance.truncated`, and a limitation naming how
  // much of the scan ran. A budget of 0 means no clock bound and is the default
  // for a caller that wants the complete census; a surface that promises a
  // latency budget passes one.
  const timeBudgetMs = Math.max(0, Math.floor(options.timeBudgetMs ?? 0))
  const deadline = timeBudgetMs > 0 ? Date.now() + timeBudgetMs : Number.POSITIVE_INFINITY
  const phasesCompleted: string[] = []
  const phasesSkipped: string[] = []
  const outOfTime = (): boolean => timeBudgetMs > 0 && Date.now() >= deadline
  /**
   * Run one phase unless the budget is already spent, and record which way it
   * went. A skipped phase returns `fallback`, which every caller supplies as the
   * empty set for its channel — so a skipped channel contributes no evidence
   * rather than wrong evidence, and the skip is declared.
   */
  const phaseMs: Record<string, number> = {}
  const phase = <T>(name: string, run: () => T, fallback: T): T => {
    if (outOfTime()) {
      phasesSkipped.push(name)
      return fallback
    }
    const startedAt = Date.now()
    const value = run()
    phaseMs[name] = Date.now() - startedAt
    phasesCompleted.push(name)
    return value
  }

  // ---- the input loads are GATED -------------------------------------------
  //
  // These two statements are the scan's INPUT, and they used to run before the
  // first `phase()` guard — so a 1 ms budget still paid for all of them, and the
  // measured cost of a `timeBudgetMs:1` call was 3.5-15.3 s warm / 35.2 s cold
  // even though every phase after them was correctly skipped. The budget bounded
  // the work AFTER the input, which is the part a small ceiling never reaches
  // (PATT-007's "the ceiling does not bound the WORK", one layer earlier).
  //
  // The 58,723 reported-symbol rows joined to their file are the larger half, and
  // nothing downstream can use them when a clearing channel is skipped: the
  // candidate loops do not run, so this array is read by `scannedSymbols` only.
  // Gating the load is therefore not a behavioural change — it removes work whose
  // outputs a budgeted answer cannot use — and when it does run, the answer says
  // so because `scannedSymbols` is 0 and the budget block names the phase.
  //
  // `fileById` stays OUTSIDE the guard: the suppression counters and the
  // import-resolution fallback read the file set, and a skipped load there would
  // turn "not measured" into "no files", which is the fabrication direction this
  // scan refuses. It is one row per file (5,737 here) and measured at ~120 ms.
  const files = raw.prepare(
    "SELECT id, relative_path AS relativePath, language, line_count AS lineCount FROM brain_file WHERE project_id = ?",
  ).all(projectId) as FileRow[]
  const fileById = new Map(files.map((f) => [f.id, f]))

  // PATT-025 — the DECLARED TABLE's blind spot, measured rather than assumed.
  //
  // The framework-convention table only knows the frameworks someone wrote a row
  // for. A project built on anything else (Go `net_http`, Django, Rails, Spring…) gets
  // NO framework suppression, and the failure mode of a hardcoded table is that this
  // is invisible: the census simply reports those entry points as orphans and nothing
  // says why. So the index's own `framework_type` census is published beside the
  // table — "these frameworks are present, these are covered, these are NOT" — and a
  // reader can see the gap instead of trusting a silence.
  const frameworkCensus = ((): { present: Array<{ framework: string; files: number }>; covered: string[]; uncovered: Array<{ framework: string; files: number }> } => {
    let present: Array<{ framework: string; files: number }> = []
    try {
      present = (raw.prepare(
        "SELECT framework_type AS framework, COUNT(*) AS files FROM brain_file " +
          "WHERE project_id = ? AND framework_type IS NOT NULL AND framework_type NOT IN ('','unknown') " +
          "GROUP BY framework_type ORDER BY files DESC, framework_type",
      ).all(projectId) as Array<{ framework: string; files: number }>).map((r) => ({ framework: String(r.framework), files: Number(r.files) }))
    } catch {
      present = []
    }
    // A framework is COVERED when a declared convention names it. Matching is on a
    // lower-cased substring in either direction, so `Next.js` covers `nextjs` and a
    // convention id like `nextjs.app-router` is attributable to its framework name.
    const declaredFrameworks = describeFrameworkConventions().map((c) => c.framework.toLowerCase())
    const covered: string[] = []
    const uncovered: Array<{ framework: string; files: number }> = []
    for (const entry of present) {
      const name = entry.framework.toLowerCase()
      const isCovered = declaredFrameworks.some((d) => d.includes(name) || name.includes(d.split(" (")[0]))
      if (isCovered) covered.push(entry.framework)
      else uncovered.push(entry)
    }
    return { present, covered, uncovered }
  })()

  // ---- symbols -------------------------------------------------------------
  // No id→file map is loaded: the file-referenced decision is answered by the
  // relationship statements' own joins, so a 310k-row map would be context the
  // scan never reads (it measured 7.1 s on the reference index for nothing).
  // The six reportable types, joined to their file's language and line count.
  const reportedTypes = [...REPORTED_SYMBOL_TYPES]
  const symbols = phase("symbolUniverse", () =>
    raw.prepare(
      "SELECT s.id, s.name, s.symbol_type AS symbolType, s.visibility, " +
        "COALESCE(s.line_start,0) AS line, COALESCE(s.line_end,0) AS lineEnd, " +
        "f.relative_path AS file, f.id AS fileId, f.language AS language, f.line_count AS fileLineCount " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
        "WHERE s.project_id = ? AND s.symbol_type IN (" + reportedTypes.map(() => "?").join(",") + ")",
    ).all(projectId, ...reportedTypes) as SymRow[],
  [] as SymRow[])

  // ---- the relationship table, reduced in SQL -----------------------------
  //
  // This used to be THREE statements over the same rows — the gate's input, the
  // coverage-gap indicator's two inputs — which on a 56,738-symbol index cost
  // 27.4s of a 27.5s scan. It was then ONE statement that read every usage
  // row into JS, which on `move` (223,880 symbols, 898,806 relationships) read
  // 710,671 rows and took 187s.
  //
  // The breakdown of that 187s, from probe-l4 on the same database:
  //
  //   COUNT(*) over the same filter, index-only        636ms
  //   SQLite reading all three non-indexed columns     17,320ms
  //   the same rows as JS objects                      65,969ms
  //   the same rows via .iterate(), no array at all    35,552ms
  //
  // Four passes over one query took 73s / 52s / 51s / 55s, so this is not a cold
  // cache. About 17s is SQLite and about 49s is better-sqlite3 materializing
  // rows that the caller immediately collapses into sets.
  //
  // The observation that makes it cheap: EVERY quantity below is
  // DISTINCT-reducible, and every bound is the SYMBOL count, not the
  // RELATIONSHIP count.
  //
  //   usedIds                 distinct target ids, clean AND anchored   <= symbols
  //   symbolsWithAnyIncoming  distinct target ids, non-self-loop        <= symbols
  //   nameEvidence            distinct target_externals, plus names    <= names
  //   fileIncomingUsage       per file: one COUNT(*), one COUNT(DISTINCT)  <= files
  //   rejectedFor             distinct (target id, reason) pairs
  //   the refusal counters    GROUP BY relationship_type, reason      <= 8 x 3
  //   referencedFiles         distinct target files, clean cross-file  <= files
  //
  // On `move` that is about 5,700 files and 223,880 symbols of output instead of
  // 710,671 rows, and none of it needs the wide `metadata` column, because the
  // evidenceClass test becomes a CASE expression in SQL.
  //
  // The gate's three conditions, their ORDER, and the coverage rule are unchanged
  // and are stated once, in GATE_SQL below, so that all six statements below
  // cannot drift apart from each other. That is the whole risk of this shape: six
  // copies of one rule is six chances to spell it differently. A rewrite here is
  // only acceptable if behaviour is provably identical, which is checked by
  // probe-fp-fingerprint — a hash over every finding's file, symbol, line, rule,
  // confidence, evidence text, limitations and remediation, plus every summary
  // counter, across nine real repositories.
  //
  // TWO CHANNELS, because "this name appears in the project" and "this symbol
  // was consumed by another symbol" are different claims, and the share of edges
  // that name no consumer is a property of the PROJECT, not of the type:
  //
  //   repo      calls  uses  imports  references   (share with a NULL source)
  //   rake        2%    0%      5%        97%
  //   ripgrep     2%    4%      0%         0%
  //   rebar3      0%    0%      0%         0%
  //   clojure     0%    3%      0%         0%
  //   lodash     83%   31%     65%        61%
  //   luarocks   17%   14%     83%        13%
  //
  // Treating lodash's 3,775 unanchored `calls` edges as proof that a specific
  // symbol was consumed is the error the old code made: 95.1% of that corpus's
  // reported orphans were then provably used. Treated as NAME evidence and gated
  // on uniqueness, the same edges can only clear a candidate whose name nobody
  // else claims — which is the claim they actually support.
  //
  // THE GATE, ONCE. Order matters and is load-bearing: a self-loop is counted as
  // a self-loop even when the same row is also `inferred` and below the
  // confidence floor, so the counters and the per-finding disclosure name the
  // first applicable reason and no other. `evidence_class` is the table's
  // VIRTUAL GENERATED column over `json_extract(metadata, '$.evidenceClass')`, so
  // naming it reads the same value the expression would while letting the
  // covering index answer the statement; a row with no evidenceClass yields NULL,
  // which compares unequal to 'inferred' in SQL exactly as `null === "inferred"`
  // is false in JS.
  //
  //   selfLoop       source_symbol_id = target_symbol_id. The symbol consumes
  //                  itself. Rake publishes these for Ruby `override` keywords
  //                  and they were the reason rake reported no candidates at all.
  //   inferred       the heuristic tier, which the analyzer documentation
  //                  discloses has no oracle.
  //   lowConfidence  the guess tier, below MIN_EDGE_CONFIDENCE.
  //
  // NAMED PARAMETERS, not `?`. This is not a style preference. SQLite binds `?`
  // in TEXTUAL order, and a `?` inside a SELECT-list expression binds BEFORE the
  // WHERE clause's placeholders — so the statement below, which reads the gate in
  // its SELECT list and repeats it in its WHERE, was written as
  //
  //   .all(projectId, ...USAGE_TYPES, MIN_EDGE_CONFIDENCE, MIN_EDGE_CONFIDENCE)
  //
  // and bound 0.7 to `r.project_id = ?`. The query matched nothing, statement (1)
  // returned zero rows, `rejectedFor` stayed empty, and every "REFUSED EVIDENCE:
  // N row(s) about this symbol" disclosure silently disappeared from the output
  // on every corpus — with the finding COUNT unchanged, so nothing looked wrong.
  // The fingerprint diff is what named it: coverage-gap text byte-identical,
  // refusal text gone.
  //
  // Six copies of one rule with positional binding is six chances to order them
  // wrong, and the failure is silent rather than an error. With names there is no
  // order to get wrong, and a missing name is an error instead of a wrong answer.
  const typeParams: Record<string, string> = {}
  const typeList = USAGE_TYPES
    .map((t, i) => {
      typeParams[`t${i}`] = t
      return `@t${i}`
    })
    .join(",")
  const usageFilter = `r.project_id = @projectId AND r.relationship_type IN (${typeList})`
  // A row the gate rejects. `CLEAN_SQL` is its exact complement.
  const GATE_SQL =
    `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL ` +
    `AND r.source_symbol_id = r.target_symbol_id THEN '${SELF_LOOP_EXCLUDED}' ` +
    `WHEN r.evidence_class = 'inferred' THEN '${INFERRED_EXCLUDED}' ` +
    `WHEN r.confidence < @minConf THEN '${LOW_CONFIDENCE_EXCLUDED}' ELSE NULL END)`
  const CLEAN_SQL = `${GATE_SQL} IS NULL`
  // The one object every statement below binds. Spelled out once so that adding a
  // statement cannot forget a name.
  const BIND = { projectId, minConf: MIN_EDGE_CONFIDENCE, ...typeParams }
  // Coverage counts every non-bookkeeping row, gated or not, because it answers
  // "did the analyzer REACH this file?", which is not the question the gate
  // answers. `contains` and `exports` are excluded for the same reason they are
  // excluded from usage everywhere else: they are the indexer's own bookkeeping,
  // and counting `exports` made Rake::TestTask look referenced because its own
  // module offers it — the definition of a declaration nobody called.
  const NOT_SELF_LOOP_SQL =
    `(r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id))`

  // Declared before the statements that fill them. `usedIds` sat below the loop
  // that filled it in the first draft of the two-channel version, so every call
  // that reached the loop body threw a TDZ ReferenceError. It was invisible for
  // a while because a probe pointed at a wrong BB_DATA_DIR, better-sqlite3
  // CREATED an empty database there, the loop never ran, and the tool reported a
  // clean project. A crash and a clean result are indistinguishable if the corpus
  // is not asserted real first.
  const usedIds = new Set<string>()
  const usedNames = new Set<string>()
  const fileIncomingUsage = new Map<string, { edges: number; sources: number }>()
  const symbolsWithAnyIncoming = new Set<string>()
  // symbolId -> the OWNER of that member, from the `contains` rows. Filled by the
  // owner-cascade statement below; see the block comment at its use site.
  //
  // `contains` is NOT usage (NON_USAGE_TYPES states why: it is the indexer's own
  // ownership bookkeeping). But a usage edge that LANDS on a member is evidence
  // about the member, and a class consumed only through its members currently has
  // zero incoming edges and is reported orphaned. That is the owner cascade
  // `bb_graph` and `bb_visualize` already implement; orphan detection did not.
  // Measured on the reference index: **86 of 246 orphaned_class candidates (35%)
  // are classes some other file really uses through a member**
  // (`validation/tools/bb_patterns/work/probe-memberfold-thorough.mts`).
  const memberOwner = new Map<string, string>()
  /** How many class-like owners the owner cascade cleared. Reported in the summary. */
  let ownerCascadeFolded = 0
  // symbolId -> how many ROWS about it were refused, and for which REASONS.
  //
  // Two numbers, not one, and the distinction matters: `rows` is what the
  // disclosure counts ("3 row(s) about this symbol were excluded") and
  // `reasons` is what it itemises. Collapsing them into one array looks like a
  // simplification and is a lie — a symbol with three refused self-loop rows and
  // one refused low-confidence row has four rows and two reasons, and reporting
  // either as the other misstates the index. The reason list is deduplicated for
  // readability; the row count is not deduplicated at all, because it is a count.
  // THE SUPPRESSION SET. Its one consumer is the membership test at the candidate
  // loop: a symbol with refused usage rows is UNRESOLVED, not dead, so it is
  // suppressed and counted instead of published.
  //
  // The per-symbol `rows`/`reasons` detail the fold also accumulates is currently
  // written and NOT read. It is kept because it is the obvious source for a
  // per-finding refusal notice, and because the ROW-vs-REASON distinction is a
  // defect this file has shipped before (a dedup made a three-row refusal report
  // one). It is declared here rather than left looking load-bearing: the numbers a
  // reader actually sees come from `edgeRejects`/`edgeRejectsByType`, which ARE
  // published in `summary.unverifiedUsageEdges`.
  const rejectedFor = new Map<string, { rows: number; reasons: string[] }>()
  const edgeRejects = { [SELF_LOOP_EXCLUDED]: 0, [INFERRED_EXCLUDED]: 0, [LOW_CONFIDENCE_EXCLUDED]: 0 }
  const edgeRejectsByType: Record<string, Record<string, number>> = {}

  // (1) The refusal counters, and which symbols a guess was keeping out of the
  //     report. This is worth recording even though it clears nothing: the
  //     concrete case that motivates it is `listen` in
  //     lib/Mojo/IOLoop/Server.pm, which has NO incoming call edge at all — the
  //     index never recorded its callers — and the only thing standing between
  //     it and a report was an `overrides` row that is simultaneously a
  //     self-loop, `inferred`, and published at 0.5. Calling it dead is the
  //     honest reading of the index; not telling the reader that a rejected
  //     guess pointed here is not.
  //
  // GROUPED ON INDEX COLUMNS, with the gate expressed as CONDITIONAL AGGREGATES
  // rather than as a computed GROUP BY key — the same defect this file's usage
  // aggregate had. Grouping `${GATE_SQL}` makes SQLite treat the CASE as an opaque
  // key, discard the covering index's order and materialise every row; grouping the
  // indexed columns and counting each reason with SUM(CASE …) streams the index.
  // The gate's PRECEDENCE is preserved exactly: the three sums below are mutually
  // exclusive by construction (self-loop first, then inferred, then low confidence),
  // which is the order GATE_SQL evaluates, so a row that is both a self-loop and
  // `inferred` is counted once, as a self-loop, exactly as before.
  // ---- the refusal gate's conditionals, and the one fold that consumes them -----
  //
  // The refusal counters and the `used` channel are two questions over ONE row set,
  // so they are read by one statement (see the `used` scan below) and folded by
  // these helpers. The gate's PRECEDENCE is load-bearing and is preserved exactly:
  // a row that is simultaneously a self-loop, `inferred` and below the confidence
  // floor is counted ONCE, as a self-loop, which is the order GATE_SQL evaluates.
  const SELF_LOOP_COND_SQL =
    `(r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id)`
  const INFERRED_COND_SQL = `(NOT ${SELF_LOOP_COND_SQL} AND r.evidence_class = 'inferred')`
  const LOW_CONF_COND_SQL =
    `(NOT ${SELF_LOOP_COND_SQL} AND COALESCE(r.evidence_class = 'inferred', 0) = 0 AND r.confidence < @minConf)`

  /** Fold one grouped row's refusal sums into the counters and the per-symbol map. */
  const foldRefusalRow = (row: {
    rt: string; id: string | null; nSelfLoop: number; nInferred: number; nLowConfidence: number
  }): void => {
    // SORTED BY REASON NAME, not by the gate's precedence. The original statement
    // was `GROUP BY relationship_type, reason, target`, so SQLite emitted one group
    // per (type, reason) in reason-name order and the per-type bucket was built in
    // THAT order. The values are identical either way, but the published
    // `byRelationshipType` object's key order is part of the answer a consumer may
    // diff, so the bucket is filled in the order the GROUP BY produced.
    const perReason: Array<[string, number]> = (
      [
        [SELF_LOOP_EXCLUDED, row.nSelfLoop],
        [INFERRED_EXCLUDED, row.nInferred],
        [LOW_CONFIDENCE_EXCLUDED, row.nLowConfidence],
      ] as Array<[string, number]>
    ).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    let total = 0
    for (const [reason, n] of perReason) {
      if (n <= 0) continue
      total += n
      edgeRejects[reason as keyof typeof edgeRejects] += n
      const bucket = (edgeRejectsByType[row.rt] ??= {})
      bucket[reason] = (bucket[reason] ?? 0) + n
    }
    if (total === 0 || row.id === null) return
    // One group per (relationship type, target), so `total` is how many rows about
    // this target were refused. The row total sums across reasons and types; the
    // reason list is deduplicated and kept in the gate's own order, so the text is
    // stable between runs.
    const entry = rejectedFor.get(row.id) ?? { rows: 0, reasons: [] }
    entry.rows += total
    // The per-FINDING reason list keeps the GATE's order (self-loop, inferred, low
    // confidence), because its own contract is "the first applicable reason first"
    // and that order is what the disclosure text has always shown.
    for (const reason of [SELF_LOOP_EXCLUDED, INFERRED_EXCLUDED, LOW_CONFIDENCE_EXCLUDED]) {
      const n = reason === SELF_LOOP_EXCLUDED ? row.nSelfLoop : reason === INFERRED_EXCLUDED ? row.nInferred : row.nLowConfidence
      if (n > 0 && !entry.reasons.includes(reason)) entry.reasons.push(reason)
    }
    rejectedFor.set(row.id, entry)
  }

  /**
   * ORDER THE BUCKET'S KEYS, once, after the fold. A JS object remembers insertion
   * order, so the per-type bucket's key order would follow whichever reason the
   * first contributing row happened to carry. The original `GROUP BY
   * relationship_type, reason, …` emitted the reasons in NAME order for every type,
   * so the published object had a stable, sorted key order that a consumer can diff.
   */
  const orderRefusalBuckets = (): void => {
    for (const rt of Object.keys(edgeRejectsByType)) {
      const ordered: Record<string, number> = {}
      for (const reason of Object.keys(edgeRejectsByType[rt]).sort()) ordered[reason] = edgeRejectsByType[rt][reason]
      edgeRejectsByType[rt] = ordered
    }
  }

  // (2) The ID channel, the per-symbol coverage channel and the NAME channel's
  //     `target_external` half are three reductions over the SAME relationship
  //     scan, so they share one GROUP BY instead of reading the table three times:
  //       used      an ANCHORED clean edge consumed this target (clears the candidate)
  //       cleanExt  a CLEAN row about this target carries an external name
  //       incoming  ANY anchored non-self-loop row points here (coverage, gated or not)
  //     The predicates are deliberately different and stay different; only the scan
  //     is shared.
  //
  //     The externals half used to be its own `SELECT DISTINCT target_external`
  //     over the whole relationship table — 12.0 s on the reference index, because
  //     it picked `brain_rel_target_ext_idx`, which carries no project predicate and
  //     so read every project's rows. `cleanExt` is that scan's own gate
  //     (`CLEAN_SQL AND target_external IS NOT NULL`, anchored or not) reproduced on
  //     rows this aggregate already holds, so the set it contributes is identical.
  //
  //     THREE notes on why this statement is shaped the way it is, each one measured:
  //
  //     · The GROUP BY key is the whole set of indexed COLUMNS, never a CASE
  //       expression. Grouping `(relationship_type, target_symbol_id)` streams
  //       `brain_rel_pattern_cover_idx` in key order; grouping a computed key makes
  //       SQLite discard that order and materialise every row, which measured
  //       10.5 s against 0.65 s for the same predicate.
  //     · `INDEXED BY` is stated rather than left to the planner. Without it the
  //       planner picked `brain_rel_proj_target_idx` (10.5 s) and never this index.
  //     · `target_symbol_id IS NOT NULL` is NOT in the WHERE. It would drop the
  //       unanchored reference rows, which are exactly the rows the name channel
  //       needs — dropping them re-instated 105 already-cleared candidates when
  //       first tried (census 5,889 against 5,784).
  phase("usageChannels", () => {
    // THREE readers of one table, as three separate streaming scans rather than one
    // three-column GROUP BY. Measured on a 980,916-relationship index (warm):
    // the single `GROUP BY (relationship_type, target_symbol_id, target_external)`
    // cost 7,866 ms and returned 133,311 rows; these three cost 1,147 + 680 +
    // 3,145 ms and return only the 33,897 / 39,932 / 79,606 values the channels
    // actually consume. The reason is the index prefix: this aggregate groups on a
    // COLUMN SUFFIX, so SQLite cannot stream index order and builds a temp b-tree
    // over every row. Each statement below filters its predicate into the WHERE and
    // groups on `target_symbol_id` alone, which IS streamable from
    // `brain_rel_pattern_cover_idx` — so it reads the index in order and needs no
    // b-tree and no per-row heap lookup.
    //
    // The three sets were proved EQUAL to the single aggregate's own `used` /
    // `incoming` / `cleanExt` sets before this replaced it
    // (`validation/tools/bb_patterns/work/bench-split2.mts`: 33,897 / 39,932 identical
    // and `equal: true` for both). Two details that are load-bearing and were both
    // wrong on a first attempt:
    //
    //  · `incoming` excludes an unanchored row. The old MAX expression was
    //    `source IS NOT NULL AND target IS NOT NULL AND source <> target`, and the
    //    id-guard outside it. A `source IS NULL OR source <> target` version reads
    //    naturally and is WRONG: it admits unanchored rows and turns 39,932 into
    //    43,650, which re-instates candidates the coverage indicator is meant to
    //    annotate rather than clear.
    //  · `used` needs its own scan because a target with both a clean anchored row
    //    and a rejected one must still be marked used; folding the clean predicate
    //    into the main scan's MAX is what made the earlier single-group version
    //    necessary in the first place.
    //
    // Each scan guards on `id IS NOT NULL` in the WHERE, which is exactly what the
    // old per-row `row.id !== null` test did for an unanchored reference row: such a
    // row carries a NAME only, and the name channel reads it below.

    /**
     * A target consumed by at least one ANCHORED CLEAN edge, AND the refusal
     * counters, in ONE statement.
     *
     * These are not related questions — "an anchored clean edge consumed this
     * target" versus "how many rows about it were refused, and why" — but they are
     * reductions over the SAME ROWS with the SAME predicate, and reading that row
     * set twice cost a median 6,172 ms against 3,172 ms for reading it once
     * (`work/merge4.mts`, four interleaved rounds, medians). The previous shape ran
     * `refusalCounters` as its own separate phase for exactly this reason.
     *
     * Folding them is only safe because the two group on the same key. The refusal
     * counters were grouped `(relationship_type, target_symbol_id)`; the `used`
     * channel needs `target_symbol_id` alone. Grouping on the finer key and letting
     * the `used` fold ignore the type gives the same set — proved equal on the
     * reference index: 33,897 ids both ways, 0 in either difference, and 0 refusal
     * diffs (`work/merge3.mts`).
     */
    const usedRows = raw.prepare(
      `SELECT r.relationship_type AS rt, r.target_symbol_id AS id, ` +
        `SUM(CASE WHEN ${SELF_LOOP_COND_SQL} THEN 1 ELSE 0 END) AS nSelfLoop, ` +
        `SUM(CASE WHEN ${INFERRED_COND_SQL} THEN 1 ELSE 0 END) AS nInferred, ` +
        `SUM(CASE WHEN ${LOW_CONF_COND_SQL} THEN 1 ELSE 0 END) AS nLowConfidence, ` +
        `MAX(CASE WHEN ${CLEAN_SQL} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used ` +
        `FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
        `WHERE ${usageFilter} ` +
        `GROUP BY r.relationship_type, r.target_symbol_id`,
    ).all(BIND) as Array<{ rt: string; id: string | null; nSelfLoop: number; nInferred: number; nLowConfidence: number; used: number }>
    for (const row of usedRows) {
      // `id` is NULL on a row about no stored symbol. The refusal counters MUST see
      // those rows — a rejected unanchored reference is exactly the evidence a
      // reader needs — but the `used` channel must not, because "some row named no
      // target" is not a consumer of anything. The original two statements had the
      // `target_symbol_id IS NOT NULL` filter on the used scan only, and dropping it
      // from the fused statement's WHERE to keep the counters whole is what makes
      // this guard necessary here.
      if (row.id !== null && row.used) usedIds.add(row.id)
      foldRefusalRow(row)
    }
    orderRefusalBuckets()

    /** A target any ANCHORED NON-SELF-LOOP row points at — coverage, gated or not. */
    const incomingRows = raw.prepare(
      `SELECT r.target_symbol_id AS id FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
        `WHERE ${usageFilter} AND r.target_symbol_id IS NOT NULL ` +
        `AND r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL ` +
        `AND r.source_symbol_id <> r.target_symbol_id ` +
        `GROUP BY r.target_symbol_id`,
    ).all(BIND) as Array<{ id: string }>
    for (const row of incomingRows) symbolsWithAnyIncoming.add(row.id)

    // ---- OWNER CASCADE -----------------------------------------------------
    //
    // A usage edge that lands on a MEMBER is evidence about that member. When the
    // owner class has no incoming edge of its own, the class is reported orphaned
    // even though the repository demonstrably uses it — `OrderColors.placed`
    // targets the property `placed`, never the class `OrderColors`, so a class
    // consumed only through static members had zero incoming edges.
    //
    // This is the SAME fold `bb_graph` and `bb_visualize` perform (their
    // `considered.ownerCascade`: "a relationship stored on a member of a selected
    // class-like symbol is attributed to that symbol"). Orphan detection lacked it.
    // Measured on the reference index before this: **86 of 246 `orphaned_class`
    // candidates (35%) were classes another FILE really used through a member**
    // (`work/probe-memberfold-thorough.mts`).
    //
    // It reads `contains` rows to learn the member→owner relation; it does NOT treat
    // `contains` as usage (NON_USAGE_TYPES is right about that). Only a member that
    // a CLEAN usage row already counts as used can clear its owner, so this can only
    // ever remove a class from the census by attributing evidence that exists.
    phase("ownerCascade", () => {
      // Only owners that are REPORTABLE class-like symbols can be the subject of an
      // `orphaned_class` finding, so only those are worth folding onto. A member's
      // `contains` parent can also be its FILE (a module-level function contains
      // nothing a class finding is about), and folding onto a file id would add a
      // non-symbol id to `usedIds`, which the candidate loop never reads — harmless
      // but pointless. Restricting the map to class-like owners keeps the fold
      // exactly as wide as the rule it serves.
      const classLike = new Set(symbols.filter((s) => CLASS_LIKE_TYPES.has(s.symbolType)).map((s) => s.id))
      // NOTE: NOT `usageFilter` here. That predicate is
      // `relationship_type IN (USAGE_TYPES)`, and `contains` is deliberately absent
      // from USAGE_TYPES (see NON_USAGE_TYPES), so combining the two matched NOTHING —
      // the first version of this phase folded zero owners and the census did not move,
      // which looked like "no owner cascade needed" rather than a broken predicate.
      // This statement reads the ownership rows only; it never treats them as usage.
      const containsRows = raw.prepare(
        `SELECT r.source_symbol_id AS owner, r.target_symbol_id AS member ` +
          `FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
          `WHERE r.project_id = @projectId AND r.relationship_type = 'contains' ` +
          `AND r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL ` +
          `AND r.source_symbol_id <> r.target_symbol_id`,
      ).all(BIND) as Array<{ owner: string; member: string }>
      for (const row of containsRows) if (classLike.has(row.owner)) memberOwner.set(row.member, row.owner)
      // WHO used each member, and did that user sit OUTSIDE the owner class?
      //
      // The first version of this phase folded on "the member is used at all", and
      // that OVER-CLEARED for exactly the reason PATT-010 exists: a class's own
      // methods reading its own fields count as usage of the member, so a class that
      // only uses itself was cleared by its own internals. Measured: **61 of the 145
      // classes that version cleared were used from their OWN FILE ONLY**
      // (`work/probe-cascade-audit.mts`), e.g. `CategoryFilter` cleared because its
      // own `build` reads its own fields.
      //
      // The fold is only sound when the user is a DIFFERENT symbol outside the owner
      // family. `attribute()` maps a symbol to the class that owns it (a method to its
      // class, a free function to itself), so "outside" is one comparison.
      const attribute = (id: string): string => memberOwner.get(id) ?? id
      const usagePairs = raw.prepare(
        `SELECT r.target_symbol_id AS member, r.source_symbol_id AS src ` +
          `FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
          `WHERE r.project_id = @projectId AND r.relationship_type IN (${typeList}) AND ${CLEAN_SQL} ` +
          `AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL ` +
          `AND r.source_symbol_id <> r.target_symbol_id ` +
          `GROUP BY r.target_symbol_id, r.source_symbol_id`,
      ).all(BIND) as Array<{ member: string; src: string }>
      let folded = 0
      const cleared = new Set<string>()
      for (const row of usagePairs) {
        const owner = memberOwner.get(row.member)
        if (owner === undefined || cleared.has(owner)) continue
        // The consumer must live OUTSIDE the owner family, or this is the class
        // consuming itself and proves nothing about whether anyone wants it.
        if (attribute(row.src) === owner) continue
        cleared.add(owner)
        if (!usedIds.has(owner)) {
          usedIds.add(owner)
          folded++
        }
      }
      ownerCascadeFolded = folded
    }, undefined)
    orderRefusalBuckets()

    /**
     * Every external name a CLEAN row is about, anchored or not — PATT-024: only
     * where the row does NOT positively say it names no project declaration.
     *
     * The name channel used to clear on any occurrence of a bare name, so a prose
     * line, a type annotation or a named argument could count as a consumer.
     *
     * THE RULE IS AN EXCLUSION, NOT A WHITELIST, and that distinction was measured
     * rather than assumed. A whitelist of "call/constructor/selector/import only" was
     * tried first and it dropped **55.7%** of the channel's names — including
     * `identifier_usage`, `go_exported_identifier`, `go_channel_operation`,
     * `instanceof_check` and `go_type_assertion` rows, which are REAL executable
     * references the analyzer had already resolved. A rule that hides those restores
     * the very false-orphan class this tool is being fixed for.
     *
     * What is left is the one thing the analyzer STATES as a negative:
     * `localBinding: true` is its own stored proof that the row "can never name a
     * project declaration" (parallel-indexer.ts:5115) — the same flag that made
     * PATT-010 reject adding the enclosing callable. Excluding it drops **7.1%** of
     * the channel's names (544 of 7,704 on bettercap) and cannot hide a real
     * reference, because a row carrying that flag does not name one.
     *
     * DECLARED RESIDUAL: this does not catch every prose case PATT-012 listed. A
     * comment or an i18n string that the analyzer never turned into a row was never
     * in this channel at all (verified: a TS comment produces no relationship row),
     * and a mention that DOES produce a row but records no position is KEPT, because
     * absence of a flag is not evidence of prose. Closing the rest needs the analyzer
     * to record the position, which is analyzer scope.
     */
    const NON_DECLARING_ROW_SQL = `(r.metadata IS NULL OR r.metadata NOT LIKE '%"localBinding":true%')`
    const externalRows = raw.prepare(
      `SELECT r.target_external AS ext FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
        `WHERE ${usageFilter} AND ${CLEAN_SQL} AND r.target_external IS NOT NULL AND ${NON_DECLARING_ROW_SQL} ` +
        `GROUP BY r.target_external`,
    ).all(BIND) as Array<{ ext: string }>
    // Every name a clean row RECORDS AS READ — the binding end of a compound
    // chain, not the whole string and not the enclosing scope. Before this, a
    // `target_external` of `<callable>\u0000<name>` reduced to itself and matched no
    // declaration, so the name channel silently cleared nothing for 56,068
    // distinct values. Adding the ENCLOSING CALLABLE was tried and rejected: it is
    // the row's own source symbol in 95.4% of rows, so it suppresses the candidate
    // that emitted the row (82 real dead symbols hidden). See `referenceSegments`.
    for (const row of externalRows) for (const name of referenceSegments(row.ext)) usedNames.add(name)
  }, undefined)

  // (3) The name channel's other half: the TARGET SYMBOL's own name on an
  //     UNANCHORED clean row. An unanchored row is ABOUT this target but names no
  //     consumer, so it is a name match and only clears an unambiguous name. This
  //     half needs a join to the symbol table, which is why it is not folded into
  //     the aggregate above.
  phase("nameChannel", () => {
    // A row the index publishes as a guess establishes NOTHING — not even that a
    // name was used. The first version of the JS loop forwarded the rejected
    // row's name into the name channel "so the identifier was not lost", and the
    // effect was ZERO candidates on every corpus: once every rejected identifier
    // became name evidence, `usedNames` covered nearly every symbol in the
    // project and the ambiguity rule cleared them all. A guess is not a sighting.
    const names = raw.prepare(
      `SELECT DISTINCT t.name AS name FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
        `JOIN brain_symbol t ON t.id = r.target_symbol_id ` +
        `WHERE ${usageFilter} AND ${CLEAN_SQL} AND r.source_symbol_id IS NULL`,
    ).all(BIND) as Array<{ name: string }>
    for (const row of names) usedNames.add(row.name)
  }, undefined)

  // (4) Per-file coverage for the coverage-gap indicator: two aggregates per
  //     file rather than one row per (file, source) pair, which was 319,201
  //     rows on `move` before this was measured.
  phase("fileCoverage", () => {
    const rows = raw.prepare(
      `SELECT t.file_id AS f, COUNT(*) AS edges, ` +
        `COUNT(DISTINCT COALESCE(r.source_symbol_id, '?')) AS sources ` +
        `FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
        `JOIN brain_symbol t ON t.id = r.target_symbol_id ` +
        `WHERE ${usageFilter} AND ${NOT_SELF_LOOP_SQL} AND t.file_id IS NOT NULL GROUP BY t.file_id`,
    ).all(BIND) as Array<{ f: string; edges: number; sources: number }>
    for (const row of rows) fileIncomingUsage.set(row.f, { edges: row.edges, sources: row.sources })
  }, undefined)

  // (5) Per-symbol coverage is now computed by the shared aggregate in (2): the
  //     `incoming` flag there is exactly the ANCHORED non-self-loop test this block
  //     used to run as a separate statement. The asymmetry with (4) is unchanged —
  //     coverage counters include every target of an anchored row, while the file
  //     aggregates include unanchored rows too.
  // (6) Cross-file referenced files, for the symbol-level channel. Built from ALL
  //     symbol types, with both endpoints resolvable to files, from the SAME
  //     gated edge set the ID channel used. This replaces a map keyed on six
  //     types that made a module-level `const`, a class field, or a type alias
  //     invisible as evidence.
  //
  //     `INDEXED BY` again: the planner's own choice here was
  //     `brain_rel_proj_type_idx` (project + type only), which forces it to hit the
  //     relationship heap for every row to read the two symbol ids. Naming the
  //     covering index took this statement from 20.1 s to 1.9 s on the reference
  //     index, which made it the single largest line in the scan.
  // ---- PATT-016: per-language CALL RESOLUTION, so a page can be discounted -------
  //
  // Orphan detection is "no inbound edge", so its precision is bounded by how many
  // edges the analyzer RESOLVED. Measured on the reference SampleApp index, the rate
  // ranges from 95.6% (sql) to 12.5% (tsx) — a 12.5% language cannot produce a
  // trustworthy census, and a reader who is told 5,000 orphans worth of findings
  // without the rate has no way to know which half to believe.
  //
  // The measurement is deliberately the cheap one: usage rows grouped by the SOURCE
  // file's language, counting how many carry a `target_symbol_id`. It does not join
  // the target, so it costs one aggregate rather than a per-row resolution, and it is
  // the ratio a reader actually needs ("of the references this language's code makes,
  // how many landed on a symbol?").
  //
  // WHAT IT DOES NOT BOUND, stated because the difference is the whole honesty of the
  // number. It counts the rows the analyzer WROTE and asks how many resolved; it cannot
  // see a reference that produced no row at all. Measured on the 201-file TS fixture:
  // **100.0% resolution beside a census of 1,400 of 2,400 functions** — every recorded
  // edge resolved, and the language still yields a page most of which is dead code
  // because most of it genuinely is not called. So a HIGH rate is not a clean bill of
  // health and a reader must not read it as one; a LOW rate is the unambiguous warning,
  // because there the tool knows it is missing edges. That asymmetry is why the rate is
  // printed as "this bounds how much of the census can be real" and not as a precision
  // estimate.
  //
  // Declared, never inferred: a language with no usage rows is absent from the map
  // rather than reported as 0%, because "no references at all" and "no resolution"
  // are different facts and only one of them is a warning.
  const callResolutionByLanguage = new Map<string, { named: number; resolved: number }>()
  phase("callResolution", () => {
    // GROUP BY the SOURCE SYMBOL, not by the joined file's language: joining
    // `brain_file` here measured **2,552-3,120 ms**, and grouping by symbol id and
    // mapping the language in JS measures **1,176-1,318 ms** for the same answer. The
    // map it needs already exists twice over — `fileById` for the language and the
    // symbol rows for the id→file edge — so the join was buying nothing.
    const rows = raw.prepare(
      `SELECT r.source_symbol_id AS sid, COUNT(*) AS named, ` +
        `SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved ` +
        `FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
        `WHERE ${usageFilter} AND r.source_symbol_id IS NOT NULL ` +
        `GROUP BY r.source_symbol_id`,
    ).all(BIND) as Array<{ sid: string; named: number; resolved: number }>
    // id→file for exactly the source symbols that appeared. The full 262k-row
    // symbol→file map costs 7.1 s and was deliberately removed from this file for
    // that reason (see PATT-001's floor note); this asks only for the distinct ids
    // the aggregate just returned, which on the reference index is 34,211 rows.
    const fileOfSymbol = new Map<string, string>()
    const sids = rows.map((r) => r.sid)
    const CHUNK = 900
    for (let i = 0; i < sids.length; i += CHUNK) {
      const chunk = sids.slice(i, i + CHUNK)
      const q = raw.prepare(
        `SELECT id, file_id AS fileId FROM brain_symbol WHERE id IN (${chunk.map(() => "?").join(",")})`,
      ).all(...chunk) as Array<{ id: string; fileId: string | null }>
      for (const r of q) if (r.fileId) fileOfSymbol.set(r.id, r.fileId)
    }
    // A source symbol that is not among the loaded rows still counts, under
    // "unknown" — dropping it would understate the denominator and inflate the rate.
    for (const row of rows) {
      const fileId = fileOfSymbol.get(row.sid)
      const lang = (fileId !== undefined ? fileById.get(fileId)?.language : undefined) ?? "unknown"
      const prev = callResolutionByLanguage.get(lang)
      callResolutionByLanguage.set(lang, {
        named: (prev?.named ?? 0) + row.named,
        resolved: (prev?.resolved ?? 0) + row.resolved,
      })
    }
  }, undefined)

  const referencedFiles = new Set<string>()
  phase("referencedFiles", () => {
    const rows = raw.prepare(
      `SELECT DISTINCT t.file_id AS f FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ` +
        `JOIN brain_symbol s ON s.id = r.source_symbol_id ` +
        `JOIN brain_symbol t ON t.id = r.target_symbol_id ` +
        `WHERE ${usageFilter} AND ${CLEAN_SQL} AND s.file_id IS NOT NULL ` +
        `AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`,
    ).all(BIND) as Array<{ f: string }>
    for (const row of rows) referencedFiles.add(row.f)
  }, undefined)

  // Ambiguity is computed over the REPORTING scope — the reported symbol types,
  // exactly the rows already loaded into `symbols` from the same project and file
  // join. Counting names there is the same decision the separate GROUP BY made, with
  // one fewer scan of the symbol table.
  const ambiguousNames = new Set<string>()
  {
    const nameCounts = new Map<string, number>()
    for (const symbol of symbols) nameCounts.set(symbol.name, (nameCounts.get(symbol.name) ?? 0) + 1)
    for (const [name, count] of nameCounts) if (count > 1) ambiguousNames.add(name)
  }

  // referencedFiles is built by statement (6) above, in SQL. The previous
  // version walked the in-memory edge list and consulted a symbol→file map, which
  // meant the edge list had to hold every clean row rather than a set of
  // distinct files. Symbol-level attribution now comes from the statements' joins,
  // where no aggregate can replace it.

  // ---- import resolution ----------------------------------------------------
  // An `imports` row now carries its SOURCE, so the specifier can be resolved
  // the way a module resolver would: relative to the importing file's own
  // directory, then matched against the real indexed path set. This replaces
  // two rounds of name matching that could not express "some OTHER file imports
  // this one":
  //
  //   flat stem set     `node:fs` cleared a local `node.ts`; src/utils/foo.ts
  //                     cleared src/other/foo.ts; 185 real files suppressed.
  //   two-segment key   correct, but could not resolve `./used`, because a
  //                     relative specifier's leading `.` and `..` are
  //                     navigation rather than identity and the importer was
  //                     unknown.
  //   resolve then match the importer is known, so `./used` from src/main.ts
  //                     resolves to src/used.ts and nothing else.
  //
  // Bare specifiers ("express", "node:fs", "com.example.Service") are package
  // or namespace references and are deliberately NOT resolved: they say nothing
  // about which local file, if any, was meant. That is the exact mistake the
  // flat stem set made.
  //
  // Where the index still cannot attribute an import to a file, the row is
  // counted and the fallback stem rule is used ONLY for those rows, and only
  // when the stem names exactly one file in the project. Measured provenance
  // with the current analyzers: 96/96 attributable on ripgrep, 18/19 on rake,
  // 0/3554 before the analyzer work — so the fallback is now a rare path
  // rather than the main one, and the report says how often it was needed.
  const importReferencedFiles = new Set<string>()
  const importUnattributedStems = new Set<string>()
  let importRowsSeen = 0
  let importRowsResolved = 0
  let importRowsUnattributed = 0
  // PATT-015: how many files the `brain_import` fallback cleared on its own.
  //
  // The `imports` RELATIONSHIP row carries `source_symbol_id`, and on a freshly indexed
  // TypeScript project every one of those is NULL (200 of 200 on the fixture), so the
  // walk below attributes NO import to the file that made it and the file-clearing
  // channel is inert. `brain_import.file_id` is the importer on every row of that table
  // — on the same fixture, 200 of 200 — and the W14 symbol channel already reads it, but
  // the FILE channel never did. Measured cost of that gap: 1,400 of 2,400 functions
  // reported orphaned (58%) on a codebase where every file imports its neighbour.
  let importFilesClearedByBrainImport = 0
  // W14 — THE HALF OF EACH IMPORT ROW THE FILE CHANNEL THROWS AWAY.
  //
  // A file-level `imports` row is NOT proof that every symbol the imported module
  // declares is used. A module import names a FILE; only the imported BINDING names a
  // DECLARATION. The engine had no way to say that, because it could not say which file
  // made an import at all: it reads the importer from
  // `brain_relationship.source_symbol_id`, set on 91 of 33,063 rows, where
  // `brain_import.file_id` is the importer on 33,047 of 33,047. On the other 32,972 the
  // read is `undefined`, the row falls into the stem fallback, and that fallback clears
  // FILES and never a SYMBOL. `TaintAnalyzer` is imported AND instantiated at
  // `src/ast/pool-worker.ts:1725-1726`, the store holds the row, and the symbol was
  // still reported as this repository's #1 dead class.
  //
  // These four maps are built from `brain_import` and are PURELY ADDITIVE — they change
  // no existing decision, and the file channel's inputs are left byte-identical:
  //
  //   importersOfFile          target file id -> { importer file ids }
  //   rootsOfFile              importer file id -> { root identifier each
  //                                                qualified_calls entry names: `a.b` -> `a` }
  //   importTargetsByImporter  importer file id -> { target file ids } (the inverse, so
  //                            unambiguous attribution needs no scan of every module)
  //   declaredNamesByFile      file id -> name -> declaring symbol id, or `null` when the
  //                            name is declared TWICE in that file: "which of these two
  //                            did the import bind?" is unanswerable from the file alone,
  //                            and answering it is the over-claim the project-wide
  //                            ambiguity rule already refuses.
  const importersOfFile = new Map<string, Set<string>>()
  const rootsOfFile = new Map<string, Set<string>>()
  const importTargetsByImporter = new Map<string, Set<string>>()
  const declaredNamesByFile = new Map<string, Map<string, string | null>>()
  // PATT-007: THIS BLOCK IS A BUDGETED PHASE.
  //
  // It was a bare `{ … }` block, so the two import-resolution walks inside it ran
  // OUTSIDE every `phase()` guard. The deadline is checked when a phase STARTS, so
  // whatever this block cost was paid in full BEFORE the next check could fire. A
  // 1,500 ms budget therefore returned after ~14.5 s — the budget bounded the phases
  // it knew about and nothing else.
  //
  // It is now wrapped in `phase("importResolution")`, and both of its per-row loops
  // check the deadline themselves (see the `if (outOfTime()) break` in each). That is
  // still not a hard interruption — a single SQLite statement cannot be interrupted
  // from here — but it bounds the WORK between row batches instead of only the work
  // between phases, which is what the row asked for.
  //
  // When the budget fires mid-walk the maps are PARTIAL, and a partial import map
  // under-clears files, which would INFLATE the candidate set (the PATT-002
  // fabrication bug). `importResolutionComplete` records that, and the clearing
  // channels treat an incomplete import walk as a skipped channel so no candidate
  // set is produced at all.
  let importResolutionComplete = true
  phase("importResolution", () => {
    const indexedPaths = new Set<string>()
    const fileDirById = new Map<string, string>()
    const fileIdByPath = new Map<string, string>()
    for (const f of files) {
      indexedPaths.add(f.relativePath)
      fileIdByPath.set(f.relativePath, f.id)
      const slash = f.relativePath.lastIndexOf("/")
      fileDirById.set(f.id, slash > 0 ? f.relativePath.slice(0, slash) : "")
    }
    // Module paths a specifier may stand for, in resolution order: the bare
    // path first (a specifier that already names the extension), then the
    // common source extensions, then the per-language index forms.
    const RESOLVABLE_SUFFIXES = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".rb", ".go", ".rs", ".lua", ".ex", ".exs", ".clj", ".java", ".kt", ".c", ".h", ".cpp", ".cs", ".php", ".pl", ".sh", ".erl", ".jl", ".swift", ".scala", ".json", ".yaml", ".yml", ".toml", ".md"]
    const INDEX_STEMS = ["index", "mod", "init", "__init__"]
    /**
     * The resolution walk, MEMOIZED on (importer directory, specifier).
     *
     * The walk is a pure function of those two values and the immutable
     * `indexedPaths` set, but it is not cheap: each call probes up to 32 suffixes
     * plus 4 index stems x 31 suffixes against a Set, and it is called once per
     * import row from TWO channels. Measured on a 5,710-file index: 25,112
     * relationship rows resolve in 25,939,02 candidate probes = 1,395 ms, and the
     * 25,395 `brain_import` rows add 2,262 ms — together 3.7 s of a 12 s call, for
     * a query whose distinct (dir, specifier) pairs are a small fraction of the
     * row count because a package lists the same relative import from many files
     * in the same directory.
     *
     * The key is the PAIR, never the specifier alone: `./util` from `src/a` and
     * from `lib/b` are different modules. A `null` result is cached too — "this
     * specifier resolves to nothing" is the expensive miss, and it repeats far more
     * often than a hit.
     */
    const resolveMemo = new Map<string, string | null>()
    const resolveAgainst = (spec: string, importerDir: string): string | null => {
      // NUL separates the two fields so neither can fabricate the other's state.
      const memoKey = importerDir + "\u0000" + spec
      const memo = resolveMemo.get(memoKey)
      if (memo !== undefined) return memo
      const answer = resolveAgainstUncached(spec, importerDir)
      resolveMemo.set(memoKey, answer)
      return answer
    }
    const resolveAgainstUncached = (spec: string, importerDir: string): string | null => {
      // Two bases, in order of authority:
      //   relative ("../x")  — resolved against the IMPORTER's directory. This
      //     is what a module resolver does and it is unambiguous now that the
      //     importer is known.
      //   root-relative ("rake/file_list", "src/lsp/hub") — resolved against the
      //     project root. Ruby, Python, and JS-partial conventions all use it,
      //     and it is safe precisely because it must name a path that EXISTS in
      //     the index: a package specifier like "node" or "express" names no
      //     indexed file and so matches nothing. That is the property the old
      //     flat stem set lacked, which is why "node:fs" could clear a local
      //     node.ts.
      const bases = spec.startsWith(".") ? [importerDir] : [""]
      for (const base of bases) {
        const joined = posixJoin(base, spec)
        for (const suffix of RESOLVABLE_SUFFIXES) {
          const candidate = joined + suffix
          if (indexedPaths.has(candidate)) return candidate
        }
        for (const stem of INDEX_STEMS) {
          for (const suffix of RESOLVABLE_SUFFIXES) {
            if (!suffix) continue
            const candidate = joined + "/" + stem + suffix
            if (indexedPaths.has(candidate)) return candidate
          }
        }
      }
      return null
    }
    const importTargets = raw.prepare(
      "SELECT r.target_external AS ext, r.source_symbol_id AS src, s.file_id AS srcFile " +
        "FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id " +
        "WHERE r.project_id = ? AND r.relationship_type = 'imports'",
    ).all(projectId) as Array<{ ext: string | null; src: string | null; srcFile: string | null }>
    // Checked every 512 rows, not every row: `Date.now()` per row would cost more
    // than the walk it bounds on a 25k-row channel, and 512 rows is far below the
    // granularity a caller can observe.
    let importRowCount = 0
    for (const row of importTargets) {
      if ((++importRowCount & 0x1ff) === 0 && outOfTime()) { importResolutionComplete = false; break }
      if (!row.ext) continue
      importRowsSeen++
      const spec = row.ext.includes(":") ? row.ext.slice(0, row.ext.indexOf(":")) : row.ext
      const importerDir = row.srcFile ? fileDirById.get(row.srcFile) : undefined
      if (importerDir === undefined) {
        // The index cannot say which file made this import. Fall back to a stem
        // match, only where that stem is unambiguous, and count it.
        importRowsUnattributed++
        const stem = stemOf(spec)
        if (stem) importUnattributedStems.add(stem)
        continue
      }
      const resolved = resolveAgainst(spec, importerDir)
      if (resolved === null) continue
      importRowsResolved++
      const resolvedId = fileIdByPath.get(resolved)
      // "Some OTHER file imports this one" is now expressible, which the
      // previous code's comment claimed and its query could not do.
      if (resolvedId && resolvedId !== row.srcFile) importReferencedFiles.add(resolvedId)
    }

    // ---- W14: the importer half, read from brain_import ---------------------------
    //
    // `brain_import.file_id` is the importer on every row and `.import_path` is the
    // CLEAN specifier. The relationship row's `target_external` instead packs
    // `<importer>\x00<specifier>:<binding>`, so a FIRST-colon slice of it yields the
    // importer's own directory rather than the specifier (GAP1b) — the resolving side
    // therefore must not be that column. Above, `resolveAgainst` is the walk that agrees
    // with the file channel; reusing it here is the point. Nothing in this block writes
    // any variable the code above reads.
    // OVER EVERY SYMBOL TYPE, not the six the report ranks. A module-level `const`, a
    // class field or a type alias is a perfectly good import target, and a name declared
    // as BOTH a `function` and a `property` in one file is ambiguous even though only the
    // first is in the reporting scope: 467 (file name) pairs in this corpus hold a
    // reported type beside a non-reported one, so a six-type map would call `read`
    // unique and clear it on an importer that is naming the property.
    // ASK FOR THE FILES THAT CAN MATTER, not for the project. `declaredNamesByFile`
    // is consulted in exactly two places: `get(sym.fileId)` for a symbol whose file
    // HAS an importer, and `get(importerId)` / `get(targetId)` for those importers
    // and the modules they import. Every file it can be asked about is therefore on
    // one side or the other of an import edge. Loading all 262,865 symbol rows of
    // the reference project to populate it cost 9.0 s of a 62 s scan — the largest
    // single statement after the two plan defects — and every row outside that set
    // was written into a map nothing would read.
    //
    // The set is derived from the import channels that are already resolved above,
    // so it holds exactly the rows any lookup can reach. The answer is unchanged: a
    // lookup for a file outside it already missed on an empty map.
    const importInvolvedFiles = new Set<string>()
    for (const fileId of importReferencedFiles) importInvolvedFiles.add(fileId)
    let w14RowCount = 0
    for (const [targetId, importerIds] of importersOfFile) {
      if ((++w14RowCount & 0x1ff) === 0 && outOfTime()) { importResolutionComplete = false; break }
      importInvolvedFiles.add(targetId)
      for (const importerId of importerIds) importInvolvedFiles.add(importerId)
    }
    for (const [importerId, targetIds] of importTargetsByImporter) {
      importInvolvedFiles.add(importerId)
      for (const targetId of targetIds) importInvolvedFiles.add(targetId)
    }
    // Prepared ONCE, outside the loop: this runs per import-involved file (3,880 of
    // 5,711 on the reference index) and re-preparing the statement on every call
    // recompiles the same SQL thousands of times.
    const declStmt = raw.prepare("SELECT id, name FROM brain_symbol WHERE file_id = ?")
    for (const fileId of importInvolvedFiles) {
      if (!fileById.has(fileId)) continue
      const rows = declStmt.all(fileId) as Array<{ id: string; name: string }>
      if (rows.length === 0) continue
      const map = new Map<string, string | null>()
      for (const d of rows) map.set(d.name, map.has(d.name) ? null : d.id)
      declaredNamesByFile.set(fileId, map)
    }
    {
      const callRows = raw.prepare(
        "SELECT file_id AS fileId, qualified_calls AS calls FROM brain_symbol " +
          "WHERE project_id = ? AND qualified_calls IS NOT NULL",
      ).all(projectId) as Array<{ fileId: string; calls: string | null }>
      for (const c of callRows) {
        if (!c.calls) continue
        let parsed: unknown
        try { parsed = JSON.parse(c.calls) } catch { continue }
        if (!Array.isArray(parsed)) continue
        const set = rootsOfFile.get(c.fileId) ?? new Set<string>()
        for (const entry of parsed) {
          if (typeof entry !== "string") continue
          const head = entry.split("(", 1)[0]
          const dot = head.indexOf(".")
          if (head) set.add(dot > 0 ? head.slice(0, dot) : head)
        }
        rootsOfFile.set(c.fileId, set)
      }
    }
    {
      const imports = raw.prepare(
        "SELECT file_id AS fileId, import_path AS importPath FROM brain_import WHERE project_id = ?",
      ).all(projectId) as Array<{ fileId: string; importPath: string }>
      for (const imp of imports) {
        if (!imp.importPath) continue
        // Only a RELATIVE specifier names a local module. A bare one ("express", "fs",
        // "node:fs") is a package or namespace reference and says nothing about which
        // local file, if any, was meant — the mistake the old flat stem set made.
        const importerPath = fileById.get(imp.fileId)?.relativePath
        if (importerPath === undefined) continue
        const importerDir = fileDirById.get(imp.fileId)
        if (importerDir === undefined) continue
        const target = resolveAgainst(imp.importPath, importerDir)
        if (target === null) continue
        const targetId = fileIdByPath.get(target)
        if (targetId === undefined || targetId === imp.fileId) continue
        // PATT-015: THIS IS ALSO FILE-CLEARING EVIDENCE.
        //
        // `brain_import.file_id` is the file that MADE the import and `targetId` is the
        // file it names, resolved through the same `resolveAgainst` walk the file channel
        // uses. Before this line the set below was populated ONLY from the relationship
        // rows, whose `source_symbol_id` the indexer can leave NULL — on a fresh TS index
        // it leaves ALL of them NULL — so the file channel cleared nothing at all while
        // this table held the answer on every row. Adding the target here is exactly the
        // claim the file rule already makes ("some other file imports this one"), sourced
        // from the table that actually records it.
        //
        // It is ADDITIVE and cannot manufacture a clearance: `targetId` is a real indexed
        // file and `imp.fileId` is a DIFFERENT real file, both resolved by path.
        if (!importReferencedFiles.has(targetId)) {
          importReferencedFiles.add(targetId)
          importFilesClearedByBrainImport++
        }
        const back = importersOfFile.get(targetId) ?? new Set<string>()
        back.add(imp.fileId)
        importersOfFile.set(targetId, back)
        const fwd = importTargetsByImporter.get(imp.fileId) ?? new Set<string>()
        fwd.add(targetId)
        importTargetsByImporter.set(imp.fileId, fwd)
      }
    }
    if (outOfTime()) importResolutionComplete = false
  }, undefined)

  /** Stems that name exactly one indexed file. A stem shared by two or more
   *  files carries no information about which one was imported. */
  const uniqueFileStems = new Set<string>()
  {
    const stemCounts = new Map<string, number>()
    for (const f of files) {
      const stem = stemOf(f.relativePath)
      stemCounts.set(stem, (stemCounts.get(stem) ?? 0) + 1)
    }
    for (const [stem, count] of stemCounts) if (count === 1) uniqueFileStems.add(stem)
  }

  /** Does an import resolve to this file, or fall back to an unambiguous stem? */
  const importedBySomething = (fileId: string, relativePath: string): boolean => {
    if (importReferencedFiles.has(fileId)) return true
    if (importUnattributedStems.size === 0) return false
    const stem = stemOf(relativePath)
    return uniqueFileStems.has(stem) && importUnattributedStems.has(stem)
  }

  // ---- the coverage-gap indicator, computed above -------------------------
  //
  // Both of its inputs are filled in the single relationship pass, and the
  // reasoning for the indicator lives here so it is not lost with the code that
  // used to fetch them.
  //
  // It covers a case the refused-evidence disclosure does not. That disclosure
  // fires for a symbol that HAD rows and had all of them refused. It does not
  // cover a symbol with no rows at all, refused or otherwise — which is exactly
  // the case the rake corpus forced: Rake::TestTask,
  // Rake::FileCreationTask and Rake::EarlyTime have no incoming relationship of
  // any kind. They are used — lib/rake.rb:51 and :57 `require_relative` their
  // files, and dsl_definition.rb:83 calls `Rake::FileCreationTask.define_task` —
  // and the index records none of it.
  //
  // The signature is available and is precise:
  //
  //   lib/rake/testtask.rb             21 incoming rows, TestTask itself has 0
  //   lib/rake/file_creation_task.rb     2 incoming rows, both `overrides`
  //                                     SELF-LOOPS on needed?/timestamp;
  //                                     FileCreationTask itself has 0
  //   lib/rake/early_time.rb            0 from 0, and EarlyTime is genuinely
  //                                     self-contained, so it is correctly
  //                                     reported with NO disclaimer
  //
  // The analyzer reached the file, recorded its other members, and did not
  // record this one. That is a coverage gap, and "no incoming edge" and "the
  // index did not look here enough" are indistinguishable from inside the engine
  // and very different to a reader. A finding in that state says so, and the
  // probe in the fixture corpus asserts the disclosure does NOT fire where there is no
  // asymmetry to report — a caveat that fires everywhere is read nowhere.
  //
  // `contains` and `exports` are excluded from both inputs, for the same reason
  // they are excluded from usage everywhere else: they are the indexer's own
  // bookkeeping. Counting `exports` made Rake::TestTask look referenced,
  // because its own module offers it — which is the definition of a declaration
  // nobody called.
  //
  // fileIncomingUsage counts unanchored rows too. This measures whether the
  // analyzer PRODUCED ANY ROW about a symbol in the file, which is a coverage
  // question; restricting it to anchored clean rows made FileCreationTask
  // invisible to the disclosure even though its file has two incoming rows.


  // ---- suppression accounting ---------------------------------------------
  // Every skip below is counted. The previous revision silently dropped
  // candidates for seven different reasons and reported none of them, so a
  // project with 5,000 real orphans and 5,000 skipped entry points looked
  // identical to a clean project.
  // PATT-021: the two classes the census is split into, declared in the answer.
  //
  // An orphan candidate is published because NEITHER clearing channel fired. The
  // channels are not equally strong, and the difference is a measured property of the
  // project rather than an opinion:
  //
  //   uniqueName    the name is declared exactly once in the reporting scope, so a
  //                 mention anywhere would have been attributable and decisive. Its
  //                 absence is real evidence of death.
  //   ambiguousName the name is declared 2+ times, so a mention of it was DISCARDED as
  //                 unattributable. The declaration may be used, with the index simply
  //                 unable to say so.
  //
  // Measured on bettercap (Go, 514 orphaned_function findings) against source, by
  // grepping every candidate and reading each hit: the unique-name class produced
  // 0 false orphans of 19, the ambiguous-name class produced 292 of 495 (59.0%).
  // Before this block the answer published both classes at one confidence and said
  // nothing about which was which.
  const dispatchBlindSpot = { uniqueName: 0, ambiguousName: 0 }

  const suppressed = {
    testPath: 0,
    hardNoise: 0,
    noiseSymbolName: 0,
    entryPointName: 0,
    nonCodeFile: 0,
    manifestFile: 0,
    ruleNotRequested: 0,
    belowMinConfidence: 0,
    usageUnresolved: 0,
    unreferencableByDesign: 0,
    // PATT-023: files/symbols suppressed because a DECLARED framework convention
    // says the framework invokes them. Not a heuristic and not silent: the
    // per-convention tally is published in summary.frameworkEntryPoints.
    frameworkEntryPoint: 0,
  }
  // Per-convention tally, so "a path rule hid 12 findings" is answerable by id.
  const frameworkSuppressedByConvention = new Map<string, number>()
  const noteFrameworkSuppression = (match: { id: string }): void => {
    suppressed.frameworkEntryPoint++
    frameworkSuppressedByConvention.set(match.id, (frameworkSuppressedByConvention.get(match.id) ?? 0) + 1)
  }

  // Path predicates are pure functions of the path; the scan evaluated them
  // once per symbol. Memoized by path.
  const testPathMemo = new Map<string, boolean>()
  const noisePathMemo = new Map<string, boolean>()
  const isTestFile = (p: string): boolean => {
    let v = testPathMemo.get(p)
    if (v === undefined) { v = AnalysisExclusions.isTestPath(p); testPathMemo.set(p, v) }
    return v
  }
  const isNoiseFile = (p: string): boolean => {
    let v = noisePathMemo.get(p)
    if (v === undefined) { v = AnalysisExclusions.isHardNoisePath(p); noisePathMemo.set(p, v) }
    return v
  }

  type OrphanCandidate = { conf: number; file: string; loc: number; symbol?: SymRow; fileRow?: FileRow; fileUsage?: { edges: number; sources: number } }
  const candidates: OrphanCandidate[] = []

  const buildSymbolFinding = (sym: SymRow, confidence: number, fileReferenced: boolean, nameAmbiguous: boolean, fileUsage: { edges: number; sources: number } | undefined): PatternFinding => {
    const classLike = CLASS_LIKE_TYPES.has(sym.symbolType)
    const rule = classLike ? "orphaned_class" : "orphaned_function"
    return {
      rule: rule as any,
      engine: ENGINE,
      severity: "info",
      confidence,
      location: { file: sym.file, line: sym.line, symbol: sym.name },
      linesOfCode: locFor(sym),
      description: `${classLike ? "Type" : "Function"} '${sym.name}' has no incoming ${USAGE_TYPES.join("/")} relationship.`,
      remediation: "Verify it is not referenced dynamically, via reflection, framework registration, or build/test config before considering removal.",
      evidence: [
        { kind: "relationship", description: `No resolved incoming relationship of type ${USAGE_TYPES.join("/")} names this symbol id. (contains/exports are indexer bookkeeping and are not usage.)` },
        { kind: "reference", description: nameAmbiguous ? `No name-matched reference either, but '${sym.name}' is declared ${2}+ times in the reporting scope, so a name reference could not have been attributed to this declaration. Candidates in this class measured 14.4% false positive against 0.0% for unambiguous names.` : `No name-matched cross-file reference (target_external) names this symbol, and its name is declared exactly once in the reporting scope, so a name reference would have been decisive if one existed.` },
        { kind: "heuristic", description: fileReferenced ? `Its file IS reached from other files by a resolved cross-file edge, which correlates with a higher false-positive rate (11.4% vs 3.7% measured across a 9-repository corpus): a reachable file is where an unrecorded reference is most likely.` : `Its file has no incoming cross-file reference at all, which correlates with a lower false-positive rate (3.7% measured).` },
        ...(fileUsage ? [{
            kind: "heuristic" as const,
            description: `COVERAGE GAP INDICATOR: this symbol has no incoming usage edge at all, but its file receives ${fileUsage.edges} incoming usage edge(s) from ${fileUsage.sources} distinct source(s). The analyzer reached this file and recorded its other members; it did not record this one. That asymmetry is the signature of a missing reference rather than of an unused declaration, and it is why this finding should be checked against the source before anything is removed.`,
          }]
          : []),
      ],
      limitations: [
        "Name-only matching cannot see dynamic dispatch, reflection, or string-based lookups.",
        ...(fileUsage
          ? [`This symbol has no recorded incoming reference while its file has ${fileUsage.edges} from ${fileUsage.sources} source(s), so the absence of evidence here is probably the analyzer's, not the code's. Verify against the source before acting on it.`]
          : []),
        ...(nameAmbiguous ? [`The name '${sym.name}' is declared more than once; unresolved name-only references are treated as uncertain and do not suppress this candidate.`] : []),
        "Framework entry points not matched by the built-in name/suffix rules may be false positives.",
        "Build configs, plugin manifests (XML), and test conventions are not scanned.",
      ],
    }
  }

  const buildFileFinding = (row: FileRow, confidence: number): PatternFinding => {
    const hasSymbols = symbols.some((s) => s.fileId === row.id)
    return {
      rule: "orphaned_file",
      engine: ENGINE,
      severity: "info",
      confidence,
      location: { file: row.relativePath, line: 1 },
      linesOfCode: row.lineCount ?? 0,
      description: `File '${row.relativePath}' has no incoming references from other files (no cross-file symbol usage, and no import specifier agreeing with its path).`,
      remediation: "Confirm the file is not an entry point, dynamically loaded, or referenced by build/test tooling before removal.",
      evidence: [
        { kind: "relationship", description: "No resolved cross-file usage relationship lands in this file." },
        { kind: "import", description: `No import specifier resolves to this file. The index attributed ${importRowsResolved} of ${importRowsSeen} import row(s) to a source file and resolved ${importReferencedFiles.size} target file(s); ${importRowsUnattributed} row(s) could not be attributed and fell back to a stem match, which applies only to a stem naming exactly one file in the project.` },
        { kind: "heuristic", description: importRowsSeen > 0 ? `The import channel was available as evidence (${importRowsSeen} row(s), ${importRowsUnattributed} unattributable).` : `The index records NO import relationships, so the only evidence channel available was cross-file symbol usage.` },
      ],
      limitations: [
        "Entry points and dynamically loaded files may appear orphaned.",
        "Build systems and non-code manifests are not scanned.",
        "An import cannot be attributed to the file that made it in this index, so a name collision inside a package cannot be used to clear a file.",
        ...(hasSymbols ? [] : ["This file contributed no reportable symbols, so the cross-file symbol channel had nothing to match on."]),
      ],
    }
  }

  // ---- symbol candidates ---------------------------------------------------
  /**
   * Channel B (W14), stated once: did a file that IMPORTS this symbol's own module
   * also NAME this symbol?
   *
   * Every clause refuses a weaker claim, in the order the weaker claim is made:
   *
   *  1. `fileIncomingUsage` is NOT consulted. A file-level edge proves the MODULE was
   *     reached, not that this DECLARATION was used; counting it here would suppress
   *     every export of every imported module — the over-clear this rule must not be.
   *  2. The name must be declared exactly once in the reporting scope (the caller
   *     checks `ambiguousNames`) and exactly once in this file. A shared name cannot be
   *     attributed to either declaration, so it stays a candidate — the same rule
   *     Channel A already applies.
   *  3. The importer must not declare the name itself, or it is naming its OWN
   *     declaration rather than the imported one. Real shape in this tree:
   *     `src/ast/engine.ts` imports a module and also declares its own
   *     `extractSfcScriptBlocks`.
   *  4. Among the modules THAT importer imports, exactly ONE may declare the name, and
   *     it must be this file. An importer importing two modules that both declare
   *     `Foo` names one of them and the index cannot say which, so neither is cleared.
   *
   * What this still cannot decide, and must not pretend to:
   *  · a symbol reached only through a DEFAULT or NAMESPACE binding
   *    (`const { X } = await import("./m")`, `import * as ns`) where the importer's
   *    root is an ALIAS, not the declaration. Those stay candidates.
   *  · a symbol used only via dynamic dispatch, reflection or a string lookup, which
   *    no channel in this file can see.
   *  · a name imported under an alias whose local spelling differs from the
   *    declaration, when the importer never names the declaration root.
   */
  const importedAndNamed = (sym: SymRow): boolean => {
    const importerIds = importersOfFile.get(sym.fileId)
    if (importerIds === undefined || importerIds.size === 0) return false
    // Clause 2: this declaration must be the file's own single owner of the name.
    if (declaredNamesByFile.get(sym.fileId)?.get(sym.name) !== sym.id) return false
    for (const importerId of importerIds) {
      // Clause 3: an importer naming its own declaration is not naming this one.
      if (declaredNamesByFile.get(importerId)?.has(sym.name)) continue
      const named = rootsOfFile.get(importerId)
      if (named === undefined || !named.has(sym.name)) continue
      // Clause 4: unambiguous attribution across the modules this importer imports.
      const declaringModules: string[] = []
      for (const targetId of importTargetsByImporter.get(importerId) ?? []) {
        if (declaredNamesByFile.get(targetId)?.has(sym.name)) declaringModules.push(targetId)
      }
      if (declaringModules.length === 1 && declaringModules[0] === sym.fileId) return true
    }
    return false
  }

  // A CANDIDATE IS AN ABSENCE, and an absence can only be asserted over the channels
  // that could have filled it. If the budget stopped a clearing channel — the usage
  // aggregate, the name channel or the cross-file reference set — then every symbol
  // whose consumer lived in that channel looks unreferenced for want of evidence, not
  // because the index holds none. Publishing those would be the dangerous direction:
  // an agent told "this is unreferenced" deletes live code, while a missed orphan
  // leaves work on the table.
  //
  // So the candidate loops do not run at all unless every CLEARING channel completed,
  // and the report says the candidate set was not attempted rather than reporting a
  // truncated-but-unqualified page. The channels that remain honest without the rest
  // are the suppression counters, which still describe what the scan saw.
  // `importResolution` belongs here, and not only as a phase name: the import walk can
  // finish INSIDE its phase and still be incomplete, because PATT-007's per-row
  // deadline check can break out of either loop. A partial import map under-clears
  // files, which would INFLATE the candidate set — the exact fabrication the skipped-
  // channel rule exists to prevent — so an incomplete walk must count as a missing
  // clearing channel, not merely as a slow one.
  // `symbolUniverse` belongs here as well as the clearing channels: if the clock
  // stopped the INPUT load, `symbols` is empty for want of reading, not for want of
  // candidates, and the same "an absence can only be asserted over the channels that
  // could have filled it" rule applies. Listing it makes a budgeted answer report
  // `candidatesAttempted: false` (nothing was looked at) rather than 0 (nothing found).
  const clearingChannels = ["symbolUniverse", "usageChannels", "nameChannel", "referencedFiles", "fileCoverage", "importResolution"]
  const clearingComplete =
    clearingChannels.every((name) => !phasesSkipped.includes(name)) && importResolutionComplete
  if (!clearingComplete) {
    suppressed.usageUnresolved = 0
  }
  for (const sym of clearingComplete ? symbols : []) {
    if (!includeTests && isTestFile(sym.file)) { suppressed.testPath++; continue }
    if (isNoiseFile(sym.file)) { suppressed.hardNoise++; continue }
    if (AnalysisExclusions.isNoiseSymbolName(sym.name)) { suppressed.noiseSymbolName++; continue }
    if (isEntryPointName(sym.name)) { suppressed.entryPointName++; continue }
    if (isNonCodeFile(sym.language)) { suppressed.nonCodeFile++; continue }
    if (isUnreferencableByDesign(sym.file, sym.language)) { suppressed.unreferencableByDesign++; continue }

    const usedByResolvedOrName = usedIds.has(sym.id) || (usedNames.has(sym.name) && !ambiguousNames.has(sym.name))
    // W14, the additive fourth channel: a file that IMPORTS this symbol's module also
    // NAMES this declaration. `usedNames` above cannot see it, because a module import
    // names a FILE and carries the module path as its binding (GAP1b), so no bound
    // declaration name survives to match on. `importedAndNamed` carries the clauses and
    // the residual unknowns; every clause is a refusal of a weaker claim.
    const usedByImport = !usedByResolvedOrName && !ambiguousNames.has(sym.name) && importedAndNamed(sym)
    const used = usedByResolvedOrName || usedByImport
    if (used) continue

    // PATT-023: a declaration INSIDE a framework-invoked file is invoked with that
    // file. Next.js renders the default export of `app/x/page.tsx`; the component
    // itself has no inbound edge, but the framework calls it. Evidence still wins:
    // this runs only for a symbol the clearing channels above did not clear.
    const fwSymMatch = classifyFrameworkEntryPoint(sym.file, false)
    if (fwSymMatch) { noteFrameworkSuppression(fwSymMatch); continue }

    const rule = CLASS_LIKE_TYPES.has(sym.symbolType) ? "orphaned_class" : "orphaned_function"
    if (!rules.has(rule as any)) { suppressed.ruleNotRequested++; continue }

    const nameAmbiguous = ambiguousNames.has(sym.name)
    const fileReferenced = referencedFiles.has(sym.fileId)

    // Evidence-derived confidence. Every term is measured, not assumed: the
    // false-positive rate below is from a 9-repository, 9-language corpus,
    // scoring each reported candidate against "is something other than
    // contains/exports pointing at this symbol, or unambiguously naming it".
    //
    //   name unique in the reporting scope : 2,581 candidates,  0.0% false positive
    //   name ambiguous                      : 6,113 candidates, 14.4% false positive
    //   file IS cross-file referenced       : 7,234 candidates, 11.4% false positive
    //   file is NOT cross-file referenced   : 1,460 candidates,  3.7% false positive
    //
    // Name uniqueness is the strongest predictor available by a wide margin, and
    // on the "unique" side the measured false-positive rate is zero in every
    // one of the nine repositories, so it carries the most weight. The
    // file-reachability term points the opposite way to intuition and the
    // measurement is what settled it: a file that other files already reach is
    // the file where an unrecorded reference is most likely, while a file with
    // no cross-file edge at all is the one most likely to be genuinely dead.
    //
    // The range is [0.30, 0.70]. The ceiling is the cap this tool has always
    // published (docs/BB_PATTERNS.md "capped at"), kept rather than raised:
    // a candidate can now move within that band, but the band did not move, so
    // the one number a downstream consumer could rely on still holds. Nothing
    // in this rule can reach 1.0, because name matching cannot see dynamic
    // dispatch, reflection, or string lookup, and that limit has not changed.
    let confidence = 0.5
    confidence += nameAmbiguous ? -0.15 : 0.15
    confidence += fileReferenced ? -0.05 : 0.05
    if (confidence < 0.3) confidence = 0.3
    if (confidence > 0.7) confidence = 0.7

    if (confidence < minConfidence) { suppressed.belowMinConfidence++; continue }
    // A symbol with usage rows the gate REFUSED is not dead code — it is code whose
    // usage this analyzer cannot resolve. Reporting it as an orphan is the dangerous
    // direction: an agent told "this is unreferenced" deletes live code, while a
    // missed orphan merely leaves work on the table. Measured on 0.1.8: 32,806 usage
    // rows were refused (32,503 of them low-confidence) while 4,570 symbols were
    // still published as candidates, and the list included `jsOnEventFunc`,
    // `jsRunFunc` and `jsEnvFunc` — all live, all registered dynamically.
    //
    // They are suppressed here and COUNTED, so the gap is a declared number instead
    // of a false accusation.
    if (rejectedFor.has(sym.id)) { suppressed.usageUnresolved++; continue }
    // The coverage-gap indicator: this symbol has NO incoming row of any kind,
    // while its file has some. Computed from the raw table rather than from
    // usedIds, because usedIds holds only what survived the gate — a symbol the
    // gate rejected is exactly the one whose absence of evidence is in question.
    const fileUsage = symbolsWithAnyIncoming.has(sym.id) ? undefined : fileIncomingUsage.get(sym.fileId)
    // PATT-021: record WHICH findings rest on the weak channel, so the answer can say
    // it instead of presenting every row at the same confidence.
    //
    // The two channels this engine has are `usedIds` (a resolved incoming edge) and
    // `usedNames` (a name mention, only trusted when the name is declared once). A
    // candidate that survives to here therefore failed BOTH. In the unique-name case
    // that is strong evidence of death; in the ambiguous-name case it is weak, because
    // a mention of the shared name was discarded as unattributable and the caller may
    // well have been this declaration.
    //
    // Measured on bettercap (Go, 514 orphaned_function findings) against source:
    //   unique-name candidates   (conf 0.6/0.7): 19 findings,  0 proven false orphans
    //   ambiguous-name candidates(conf 0.3/0.4): 495 findings, 292 proven false orphans (59.0%)
    // So the ambiguity flag the confidence already encodes is a real precision signal,
    // and the answer was the only place it was not published.
    if (nameAmbiguous) {
      dispatchBlindSpot.ambiguousName++
    } else {
      dispatchBlindSpot.uniqueName++
    }
    candidates.push({ conf: confidence, file: sym.file, loc: locFor(sym), symbol: sym, fileUsage })
  }

  // ---- file candidates -----------------------------------------------------
  // A file is scanned even when it contributed no reportable symbols, so
  // summary.scannedFiles describes this branch's real scope. It used to count
  // only files that happened to hold one of the six types (1,400) while this
  // branch iterated all 1,654 rows.
  const fileScope = new Set<string>()
  if (rules.has("orphaned_file") && clearingComplete) {
    for (const file of files) {
      if (!includeTests && isTestFile(file.relativePath)) continue
      if (isNoiseFile(file.relativePath)) continue
      if (isManifestFile(file.relativePath)) { suppressed.manifestFile++; continue }
      // The SAME by-design rule that suppresses a symbol must suppress its FILE. Verification
      // on the published 0.2.0 caught this: src/polyfills.ts was still reported as
      // `orphaned_file` even though its symbols were correctly suppressed — a file that is
      // loaded for its side effect has no referencing symbol AND no importing module, so the
      // file rule fired with nothing left to contradict it.
      if (isUnreferencableByDesign(file.relativePath, file.language)) {
        suppressed.unreferencableByDesign++
        continue
      }
      const stem = stemOf(file.relativePath)
      if (ENTRY_POINT_FILE_STEMS.has(stem.toLowerCase())) continue
      fileScope.add(file.id)

      const referencedBySymbol = referencedFiles.has(file.id)
      if (referencedBySymbol || importedBySomething(file.id, file.relativePath)) continue

      // PATT-023: the framework may be the only caller. A DECLARED convention
      // (framework-entry-points.ts) says so; evidence beats convention, so this
      // only fires when nothing referenced the file above.
      const fwMatch = classifyFrameworkEntryPoint(file.relativePath, false)
      if (fwMatch) { noteFrameworkSuppression(fwMatch); continue }

      // Evidence-derived. A file rule is only as trustworthy as the channels it
      // could consult: when the index records no imports at all (Erlang, Rust,
      // Clojure, Python, Mojo, Ruby in this corpus record zero), the file
      // verdict rests on the symbol channel alone and must say so by scoring
      // lower rather than by hiding.
      let confidence = importRowsSeen > 0 ? 0.5 : 0.3
      if (isNonCodeFile(file.language)) confidence += 0.05

      if (confidence < minConfidence) { suppressed.belowMinConfidence++; continue }
      candidates.push({ conf: confidence, file: file.relativePath, loc: file.lineCount ?? 0, fileRow: file })
    }
  } else if (clearingComplete) {
    for (const sym of symbols) if (!isTestFile(sym.file) && !isNoiseFile(sym.file)) fileScope.add(sym.fileId)
  }

  // ---- rank ----------------------------------------------------------------
  // Confidence first, then size, then PRODUCT CODE, then path.
  //
  // The previous comparator was confidence then path, and because every symbol
  // candidate had the same confidence the page became an alphabetical prefix of the
  // repository: on a 1,654-file index the default page was 59 rows of
  // .github/workflows/*.yml, 39 of docs/*.md, and 0 under src/. The size term fixed
  // that for files, but not for symbols, where `loc` is frequently equal.
  //
  // PATT-019: the same defect one layer up, measured on SampleApp. With confidence
  // and size tied, `localeCompare` decides, and `_` (U+005F) sorts before every
  // letter — so `_dev/` and `_local/` won every tie against `lib/`, `functions/` and
  // `website/`, and the first page was 29 of 30 rows in probe directories with ZERO
  // in the 1,243-file app. Product code now sorts before ancillary directories at
  // equal confidence and equal size; ancillary candidates are still REPORTED, just
  // never ahead of the application.
  //
  // Kept in sync with `isNonProductPath` in rules.ts by the PATT-019 gate, which
  // feeds one path list to both and asserts they agree.
  const ancillaryRank = (file: string): number => {
    const first = String(file ?? "").split("/")[0] ?? ""
    if (first.length === 0) return 0
    return first.startsWith("_") || (first.startsWith(".") && first !== "." && first !== "..") ? 1 : 0
  }
  candidates.sort((a, b) => b.conf - a.conf || b.loc - a.loc || ancillaryRank(a.file) - ancillaryRank(b.file) || a.file.localeCompare(b.file))

  const truncated = candidates.length > maxResults
  const page = candidates.slice(0, maxResults).map((c) =>
    c.symbol
      ? buildSymbolFinding(c.symbol, c.conf, referencedFiles.has(c.symbol.fileId), ambiguousNames.has(c.symbol.name), c.fileUsage)
      : buildFileFinding(c.fileRow!, c.conf),
  )

  const byRule: Record<string, number> = {}
  for (const f of page) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1

  const candidatesByRule: Record<string, number> = {}
  let candidatesConfidenceSum = 0
  for (const c of candidates) {
    const rule = c.symbol ? (CLASS_LIKE_TYPES.has(c.symbol.symbolType) ? "orphaned_class" : "orphaned_function") : "orphaned_file"
    candidatesByRule[rule] = (candidatesByRule[rule] ?? 0) + 1
    candidatesConfidenceSum += c.conf
  }

  // ---- the budget declaration ----------------------------------------------
  //
  // A report that stopped on the clock is NOT a report that found fewer orphans.
  // It is a report whose candidate set was never attempted, and every consumer
  // downstream — the text surface, `history`, `recordRun`, an LSP hover — would
  // otherwise read "0 candidates" as "this project has no dead code". So the budget
  // block names the phases that ran and the ones that did not, and
  // `candidatesAttempted` distinguishes "the scan ran and found none" from "the
  // scan did not run".
  //
  // `truncated` and `sampled` are both raised when the budget fired, because what
  // came back is a prefix of the census under a clock bound rather than under
  // maxResults, and neither bound may be silent.
  const budgetExhausted = phasesSkipped.length > 0
  //
  //
  // A report that stopped on the clock is NOT a report that found fewer orphans.
  // It is a report whose census covers only the part that ran, and every consumer
  // downstream — the text surface, `history`, `recordRun`, an LSP hover — would
  // otherwise read a cut-off sample as a complete set. So the block carries the
  // budget, whether it fired, and WHICH phases never ran; and a scan that stopped
  // before the candidate loops marks the report truncated so no surface can
  // present it as whole.

  return {
    findings: page,
    provenance: makeProvenance({
      evidenceClass: "static_finding",
      engine: ENGINE,
      engineVersion: "m10.03",
      projectId,
      source: "brain_symbol+brain_relationship+brain_file",
      limitations: [
        "Dynamic dispatch, reflection, string references, and external manifests are not fully observable.",
        // PATT-021: the class the tool cannot settle, named in the limitations as well as
        // counted in `summary.dispatchBlindSpot`. A limitation a reader has to derive
        // from other fields is one most readers never see.
        ...(dispatchBlindSpot.ambiguousName > 0
          ? [`${dispatchBlindSpot.ambiguousName} of ${dispatchBlindSpot.uniqueName + dispatchBlindSpot.ambiguousName} symbol candidate(s) have a name declared more than once in the reporting scope. For those, a name mention was seen and DISCARDED as unattributable, so "no inbound edge" and "a reference the analyzer could not bind" are the same observation. Measured against source on bettercap (Go): ambiguous-name candidates were 59% false orphans (292/495) against 0% (0/19) for unique-name candidates. Treat an ambiguous-name finding as a lead, not as a deletion candidate.`]
          : []),
        ...(ambiguousNames.size ? [`${ambiguousNames.size} duplicate symbol name(s) in the reporting scope were treated as ambiguous rather than globally resolved.`] : []),
        ...(importRowsSeen === 0 ? ["The index records no import relationships, so file-level findings rest on the cross-file symbol channel alone."] : []),
        ...(importRowsUnattributed > 0
          ? [`${importRowsUnattributed} of ${importRowsSeen} import row(s) name no source file, so they could only be matched by stem; a stem shared by two or more files carries no path evidence and was ignored.`]
          : []),
        `Non-code files (${[...NON_CODE_LANGUAGES].slice(0, 6).join(", ")}, ...) contribute no symbol candidates; they are still indexed and still checked as whole files.`,
        ...(budgetExhausted
          ? [`The ${timeBudgetMs} ms time budget fired, so the census covers only the phases that ran (${phasesCompleted.join(", ") || "none"}); ${phasesSkipped.join(", ")} did not run. This report is a SAMPLE of the candidate set, not its size.`]
          : []),
        // PATT-016: name the languages whose resolution is too weak for the census to
        // mean much. This is the limitation a reader most needs, because it is the one
        // that turns "5,000 orphans" into "an unknown fraction of them are real".
        ...(() => {
          const weak = [...callResolutionByLanguage.entries()]
            .filter(([, v]) => v.named >= WEAK_RESOLUTION_MIN_ROWS && v.resolved / v.named < WEAK_RESOLUTION_RATE)
            .sort((a, b) => a[1].resolved / a[1].named - b[1].resolved / b[1].named)
            .map(([lang, v]) => `${lang} ${(v.resolved / v.named * 100).toFixed(1)}%`)
            .slice(0, 5)
          return weak.length
            ? [`CALL RESOLUTION IS LOW for ${weak.join(", ")} (resolved / named usage edges written by that language's own code). An orphan is "no inbound edge", so in these languages a candidate may simply be a reference the analyzer could not resolve. This BOUNDS ONE ERROR SOURCE and is not a precision estimate: it counts the edges that were WRITTEN and cannot see a reference that produced no row at all, so a high rate does not certify the census either. Verify against source before acting on a candidate in these languages.`]
            : []
        })(),
      ],
      // A budgeted report is truncated for the same reason a paged one is: what
      // was returned is a prefix of the set, and the bound that cut it is a clock
      // rather than maxResults. Both are declared, and neither is silent.
      truncated: truncated || budgetExhausted,
      sampled: budgetExhausted,
    }),
    summary: {
      total: page.length,
      byRule,
      scannedSymbols: symbols.length,
      scannedFiles: fileScope.size,
      truncated: truncated || budgetExhausted,
      candidatesTotal: candidates.length,
      candidatesByRule,
      candidatesAverageConfidence: candidates.length ? candidatesConfidenceSum / candidates.length : 0,
      // New: why the candidate set is the size it is. Every number the scan
      // discarded, so "the tool found nothing" is distinguishable from "the
      // tool suppressed everything it saw".
      suppressedByReason: suppressed,
      // PATT-023: WHICH declared framework conventions suppressed a finding, how
      // many each hid, and the published table so a reader can audit the rule
      // rather than trust an opaque pattern. Declared even when empty, because
      // "no convention fired" and "this build has no conventions" must differ.
      // PATT-024: the name channel no longer clears on a row the analyzer itself
      // states names no project declaration. The answer says what that means.
      nameChannelPosition: {
        rule: "exclude-rows-the-analyzer-marks-non-declaring",
        excluded: ["localBinding:true"],
        measuredOnBettercap: {
          distinctNamesBefore: 7704,
          distinctNamesAfter: 7160,
          namesNoLongerClearing: 544,
          fraction: 0.071,
        },
        whitelistRejected: {
          why: "A whitelist of call/constructor/selector/import positions was tried first and dropped 55.7% of the channel's names, including identifier_usage, go_exported_identifier, go_channel_operation, instanceof_check and go_type_assertion rows that are REAL executable references. Hiding those restores the false-orphan class this tool is being fixed for, so the rule is an exclusion of what the index POSITIVELY denies, not a whitelist of what it happens to flag.",
        },
        note: "A name clears a candidate unless every row naming it carries `localBinding:true` — the analyzer's own stored proof that the row can never name a project declaration. Rows with no recorded position are KEPT: absence of a flag is not evidence of prose. DECLARED RESIDUAL: a comment or i18n string the analyzer never turned into a row was never in this channel at all, and closing the remaining prose shapes needs the analyzer to record the mention position (analyzer scope).",
      },
      frameworkEntryPoints: {
        suppressed: suppressed.frameworkEntryPoint,
        byConvention: Object.fromEntries([...frameworkSuppressedByConvention.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
        conventionsDeclared: describeFrameworkConventions(),
        // PATT-025: the table's blind spot, declared. `present` is the index's own
        // framework census; `uncovered` is what no convention can suppress, so a
        // reader knows the orphan set in those files is NOT framework-filtered.
        coverage: {
          present: frameworkCensus.present,
          covered: frameworkCensus.covered,
          uncovered: frameworkCensus.uncovered,
        },
        note: suppressed.frameworkEntryPoint > 0
          ? `${suppressed.frameworkEntryPoint} declaration(s) were NOT reported as orphans because a DECLARED framework convention says the framework invokes them; the file or symbol has no project-level inbound edge by design. Each total is attributable to a convention id below.`
          : `No declaration was suppressed by a framework convention on this scan. The declared table is still listed so a reader can see what WOULD be suppressed.`,
      },
      // PATT-021: WHICH findings rest on the weak channel, and the measured error rate
      // of each class. A reader who knows that 94% of the page is ambiguous-name work
      // can treat it as a lead list; a reader told nothing cannot.
      //
      // The two rates are the only per-class precision numbers this tool has measured
      // against source, and they are reported WITH their corpus and method so they
      // cannot be mistaken for a general precision estimate:
      //   bettercap @ 4c7590f1, Go, 514 orphaned_function findings, every candidate
      //   checked by identifier search over the whole tree excluding comments,
      //   declarations, interface blocks, string literals, cgo prototypes and
      //   cross-package free-function calls.
      dispatchBlindSpot: {
        ...dispatchBlindSpot,
        // The class the two channels cannot clear, stated once: a same-file or
        // interface-mediated use produces no resolved edge when the analyzer does not
        // bind it, and the name channel cannot see it either when the name is shared.
        why: "An orphan is 'no inbound edge'. When a reference exists but the analyzer did not bind it to this declaration — interface dispatch, same-file use, reflection, or an ambiguous name whose mention was discarded — the candidate and the missed reference are the SAME observation. This count is how many findings that can apply to.",
        measuredElsewhere: {
          corpus: "bettercap (Go)",
          findings: 514,
          uniqueNameFalseOrphanRate: 0,
          uniqueNameSample: 19,
          ambiguousNameFalseOrphanRate: 0.59,
          ambiguousNameSample: 495,
          method: "identifier search over the whole tree, excluding comments, declarations, interface declaration blocks, string literals and cgo prototypes; a finding counts as a false orphan only when a use is proven by receiver-type, interface satisfaction, unique name or same-package free call",
        },
      },
      // How much usage evidence the scan refused to believe, and why. The
      // orphan page is the product of what is believed, so the volume that was
      // NOT believed is part of the result and is reported with it. These rows
      // are the index's own published confidence and evidence class, so the
      // numbers are the analyzer's, not this tool's opinion of them.
      unverifiedUsageEdges: {
        total: edgeRejects[SELF_LOOP_EXCLUDED] + edgeRejects[INFERRED_EXCLUDED] + edgeRejects[LOW_CONFIDENCE_EXCLUDED],
        byReason: {
          [SELF_LOOP_EXCLUDED]: edgeRejects[SELF_LOOP_EXCLUDED],
          [INFERRED_EXCLUDED]: edgeRejects[INFERRED_EXCLUDED],
          [LOW_CONFIDENCE_EXCLUDED]: edgeRejects[LOW_CONFIDENCE_EXCLUDED],
        },
        byRelationshipType: edgeRejectsByType,
        minimumConfidence: MIN_EDGE_CONFIDENCE,
      },
      importResolution: {
        rowsSeen: importRowsSeen,
        attributedToASourceFile: importRowsSeen - importRowsUnattributed,
        unattributed: importRowsUnattributed,
        resolvedToAFile: importRowsResolved,
        filesClearedByImport: importReferencedFiles.size,
        // PATT-015: of those, how many were cleared by the `brain_import` fallback
        // because the `imports` relationship row named no source file. A non-zero value
        // here means the relationship channel was partly or wholly inert and the answer
        // would have been wrong without the fallback; `filesClearedByImport` alone cannot
        // distinguish "both channels agree" from "one channel is dead".
        filesClearedByBrainImportFallback: importFilesClearedByBrainImport,
      },
      // PATT-016: how much of the graph this census rests on, per language.
      //
      // Sorted by the weakest rate first, because the language a reader most needs to
      // discount is the one at the TOP of this list — not the one with the most rows.
      // `languageCallResolution[].rate` is resolved/named; a language below 50% cannot
      // produce a trustworthy orphan census and the answer says so in a limitation.
      callResolution: {
        byLanguage: [...callResolutionByLanguage.entries()]
          .map(([language, v]) => ({
            language,
            namedReferences: v.named,
            resolvedReferences: v.resolved,
            rate: v.named > 0 ? Number((v.resolved / v.named).toFixed(4)) : 0,
          }))
          .sort((a, b) => a.rate - b.rate || b.namedReferences - a.namedReferences),
        weakestLanguage: [...callResolutionByLanguage.entries()]
          .filter(([, v]) => v.named >= 100)
          .sort((a, b) => a[1].resolved / a[1].named - b[1].resolved / b[1].named)[0]?.[0] ?? null,
        languageCount: callResolutionByLanguage.size,
      },
      // The owner cascade, declared so a reader can see that a class absent from the
      // census may be absent because a MEMBER was used rather than because the class
      // itself had an incoming edge. Same fold bb_graph/bb_visualize publish.
      ownerCascade: {
        foldedClasses: ownerCascadeFolded,
        membersWithAClassOwner: memberOwner.size,
        relationshipType: "contains",
        rule:
          "a class-like symbol is cleared when a CLEAN usage row counts one of its members as used; " +
          "`contains` itself is never treated as usage. Declared here so a cleared class is attributable",
      },
      // The bound itself, so a caller can tell a complete census from a sample
      // without parsing prose. `exhausted: true` means `candidatesTotal` is a
      // lower bound over the phases that ran, never a set size.
      budget: {
        timeBudgetMs,
        exhausted: budgetExhausted,
        phasesCompleted: [...phasesCompleted],
        phasesSkipped: [...phasesSkipped],
        // Per-phase wall time, so the budget's own claim ("the scan cost X in
        // phase Y") is a measurement a reader can check rather than an assertion.
        phaseMs: { ...phaseMs },
        // False means the candidate loops were NOT run, because a channel that
        // clears candidates did not complete. `candidatesTotal` is then 0 because
        // nothing was attempted, which is a completely different statement from
        // "the scan looked and found no dead code".
        candidatesAttempted: clearingComplete,
        clearingChannelsMissing: clearingChannels.filter((name) => phasesSkipped.includes(name)),
      },
    } as PatternReport["summary"],
  }
}
