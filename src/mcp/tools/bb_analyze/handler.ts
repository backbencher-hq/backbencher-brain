// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the handler for bb_analyze — the adapter that parses arguments, calls the owning engine, and shapes the tool result.
// WHICH TOOL IT SERVES — bb_analyze (see src/mcp/tools/bb_analyze/descriptor.ts for mutability, modes and schema).
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_analyze.md, docs/BB_*.md for its guide page, validation/tools/bb_analyze/**, and the gate scripts named in its task.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_analyze/descriptor.ts (schema/defaults), the owning engine modules it calls, docs/tools/bb_analyze.md, and its gate scripts.
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, freshness flags,
//   read/write boundary, and the no-regex policy (validation/tools/regex-allowlist.json).
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolHandler, ToolContext, ToolResult, ToolArguments } from "../shared"
import { derivedStaleness, SECURITY_FINDINGS_WINDOW, SECURITY_SUSPICIOUS_WINDOW, SECURITY_SCAN_CAP, SECURITY_RECORD_RUN_CENSUS_CAP, ANALYZE_GRAPH_WALK_CEILING_MS, textResult, boundedResult, autoRefreshFile, readSnippet, resolveProjectPath, ensureWithinProject, resolveSafeReadPath, readIndexedFile, describeUnknownFilters, } from "../shared"
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { BrainDatabase } from "../../../brain/database"
import { annotationId, annotationReachability, canonicalFilePath } from "../../../brain/annotation-store"
import { BrainTools, PatternBrainTools } from "../../../ast/tools"
import { quickAnswer } from "../../../intelligence/search/quick-answer"
import { detectOrphans } from "../../../intelligence/patterns/orphans"
import { ASTEngine } from "../../../ast/engine"
import { checkResultsFreshness, fileUnchangedSince, resolveRowsFreshnessDetailed, buildStalenessEnvelope, FRESHNESS_REMEDIATION, FRESHNESS_REMEDIATION_MANUAL_ONLY, type FreshnessSummary } from "../../../brain/freshness"
import { CrossLanguageSecurityAnalysis } from "../../../security/cross-language-security"
import { DependencyGraphVisualizer } from "../../../ast/dependency-graph-visualizer"
import { CrossLanguageIntelligence } from "../../../ast/cross-language-intelligence"
import { CrossLanguageMigrationAssistant } from "../../../ast/cross-language-migration-assistant"
import { indexProjectParallel, reindexFilesParallel, wipeProjectData } from "../../../ast/parallel-indexer"
import { collectStaleFiles, maybeAutoRefresh, autoRefreshLine } from "../../../ast/auto-refresh"
import { TOOL_DESCRIPTORS } from "../../tool-registry"
import { testQuality } from "../../../intelligence/testing/quality"
import { executeEdit, type EditRequest } from "../../../intelligence/edit/edit-engine"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../intelligence/health/health-provider"
import { generateDocumentation, formatDocumentation, type DocRequest } from "../../../intelligence/documentation/doc-engine"
import { visualizeProject, formatVisualization, renderVisualizationStudio, type VisualizationRequest, type VisualizationScope, type VisualizationLayout } from "../../../intelligence/visualization/visualization-engine"
import { generateMigrationPlans, formatMigrationPlans } from "../../../intelligence/migration/migration-engine"
// The ONE owner of the evidence-tier vocabulary and derivation. The agent
// door CALLS it. It used to carry a drifted copy of the rule — see the
// `tierFor` delegation in bb_graph below for the shape of
// defect a copy-projection is.
import { classifyTier } from "../../../lsp/evidence_tier"
import { tierForCrossLanguageEdge, factsFromRows, storedCrossLanguageRows, storedCrossLanguageFactsByName, CROSS_LANGUAGE_DEFAULT_LIMIT, CROSS_LANGUAGE_MAX_LIMIT } from "../../../lsp/cross_language_hover"
import { getProjectStats } from "../../../intelligence/analysis/project-stats"
import { getFileDependencies, dependencyProvenance, dependencyPageProvenance, normalizeScopePath, scopeFileCount } from "../../../intelligence/analysis/dependencies"
import { analyzeComplexity } from "../../../intelligence/analysis/complexity"
import { testMapping, testGaps, testImpact } from "../../../intelligence/testing/test-intel"
import { makeProvenance } from "../../../intelligence/evidence"
import type { AnalysisFindingInput } from "../../../intelligence/contracts"
import {
  ANALYZE_MODES,
  LIMIT_MODES,
  LIMIT_RULES,
  limitRefusal,
  limitCeilingRefusal,
  defaultLimitFor,
  limitDefaultsLine,
  type AnalyzeMode,
  TARGET_MODES,
  FILEPATH_MODES,
  TARGET_REQUIRED_MODES,
  FILE_DISAMBIGUATION_MODES,
  DEPTH_MODES,
  isRetiredMode,
  retiredModeRefusal,
} from "./contract"

export const handler: ToolHandler = async (args, { projectId }) => {
    const mode = String(args.mode ?? "")
    // ANLZ-016 — THE RETIREMENT GUARD.
    //
    // Four modes were cut because they duplicated a sibling tool and answered it
    // less completely. The MCP/CLI boundary normally refuses an unknown enum
    // value before this function runs, so this guard is what answers a caller
    // that reaches the handler directly (in-process, a host that validates
    // loosely, or the gate that asserts the retirement). It exists so that the
    // HELPFUL refusal is a property of the tool rather than of one transport:
    // a caller learns WHICH door answers their question and WHY this one stopped.
    if (isRetiredMode(mode)) return textResult(retiredModeRefusal(mode), true)
    // ANLZ-005: `includeTests` was READ below but was absent from this set and
    // from the schema, so validation rejected it before the handler could ever
    // see it — the line was dead and the engine could never be told to include
    // test files. Test sources are filtered out of `dependencies` BY DEFAULT
    // (real coupling, but not blast radius) and each row publishes how many were
    // removed in `testFilesExcluded`. A count of what was hidden, with no way to
    // ask to see it, is an undisclosed filter; the parameter is now declared,
    // validated and documented rather than deleted, because the engine already
    // implements it and the exclusion is otherwise one-way.
    //
    // ANLZ-016 removed `maxDepth` and `file` from this set WITH the four modes
    // that were the only ones taking them. Leaving them here would accept a
    // parameter that every surviving mode then refuses — the same defect shape
    // as ANLZ-001 in the other direction.
    const allowed = new Set(["mode", "target", "filePath", "limit", "includeTests"])
    // `limit` is ONE parameter with ONE meaning: the most items this answer
    // returns. For dependencies it is files, for the test-intel modes entries,
    // and for the graph modes EDGES PER DIRECTION — because a caller who
    // passes limit:10 to `callers` means ten callers, not ten files. It was
    // previously refused outright on the graph modes, which left the largest
    // answers in the tool (measured: 87,038 bytes for one `callers` call on a
    // 93-file corpus) with no way at all to ask for less.
    //
    // ANLZ-001: the set, the ceiling and the default are declared ONCE in
    // ./contract.ts and only READ here. They used to be three independent
    // transcriptions (this set, the ceiling map below, and prose in the
    // descriptor), which is how the shipped example came to name a limit that
    // this line refuses.
    if (args.limit !== undefined && !LIMIT_MODES.has(mode)) {
      return textResult(limitRefusal(mode), true)
    }
    if (args.limit !== undefined && Number(args.limit) === 0) {
      // limit 0 became an empty answer that reads as "this project has no
      // dependencies". That is a measurement claim, and it was never taken.
      return textResult("bb_analyze " + mode + ": limit must be at least 1 — limit 0 returns an empty result that is indistinguishable from a real answer", true)
    }
    // The floor is refused because an empty page is indistinguishable from a
    // real answer; the CEILING is refused for the same reason in the other
    // direction. `limit` had a floor and no ceiling, so the schema's "maximum
    // items returned" named no maximum: `limit: 2147483648` was accepted and
    // answered with the whole corpus, which on a large project is an answer too
    // big to read rather than one too big to hold.
    //
    // It is refused, not clamped. Clamping would return a page that looks like
    // the caller's request was honoured, which is the failure this whole
    // parameter exists to prevent.
    if (args.limit !== undefined && Number(args.limit) > LIMIT_RULES[mode as AnalyzeMode].ceiling!) {
      return textResult(limitCeilingRefusal(mode), true)
    }
    // A target is echoed into the answer's `reason` and `target` fields. A
    // 4,000-character target therefore produced a 9,409-byte "not found" —
    // about 2.6k tokens spent on two words of information. The echo is kept,
    // because it is how a caller tells WHICH name was looked up, and elided
    // with its length stated so nothing is silently shortened.
    const MAX_TARGET_ECHO = 200
    const unused = Object.keys(args).filter((key) => !allowed.has(key))
    if (unused.length) return textResult(`bb_analyze ${mode || "unknown"}: irrelevant options: ${unused.join(", ")}`, true)
    const target = args.target ? String(args.target) : ""
    // The search term and the ECHO are different things. A 4,000-character
    // target produced a 9,409-byte "not found" (~2.6k tokens for two words of
    // information) because it is echoed into `target` and `reason`. Truncating
    // the SEARCH TERM to fix that would search for a different symbol than the
    // caller asked for — a wrong answer instead of a long one. So the full
    // string is resolved and only the echo is bounded, with its full length
    // stated so nothing is silently shortened.
    const echo = (t: string): string =>
      t.length > MAX_TARGET_ECHO ? `${t.slice(0, MAX_TARGET_ECHO)}…(+${t.length - MAX_TARGET_ECHO} more characters)` : t
    const targetModes = TARGET_MODES
    // filePath scopes dependencies plus the three test-intel modes (path
    // prefix); stats stays project-wide and rejects filePath.
    const fileModes = FILEPATH_MODES
    if (args.target && !targetModes.has(mode)) return textResult(`bb_analyze ${mode}: irrelevant options: target`, true)
    if (args.filePath && !fileModes.has(mode)) return textResult(`bb_analyze ${mode}: irrelevant options: filePath`, true)
    // `includeTests` is meaningful on `dependencies` only: it is the one mode
    // whose engine filters test sources and reports the count it removed.
    if (args.includeTests !== undefined && mode !== "dependencies") {
      return textResult(
        `bb_analyze ${mode}: includeTests does not apply to this mode — it restores test-file dependencies on mode "dependencies", which filters them by default and publishes how many it removed (testFilesExcluded). The test-intel modes are ABOUT test files and take filePath instead. Refusing it rather than ignoring it.`,
        true,
      )
    }
    if (args.includeTests !== undefined && typeof args.includeTests !== "boolean") {
      return textResult(`bb_analyze ${mode}: includeTests must be a boolean`, true)
    }
    // ANLZ-016: the `maxDepth` and `file` handling that lived here is GONE with
    // the four modes that were the only ones taking either parameter.
    //
    // ANLZ-002 made depth a declared, parameterised bound so `bb_analyze callers`
    // and `bb_graph` could not disagree on a default question; SYS-010 made `file`
    // a declared parameter so the tool would honour the remediation its own
    // engine published. Both rows are still satisfied — by the door that owns
    // those questions now. `bb_graph` takes `maxDepth` and `file`, defaults depth
    // to the same 5, and publishes the same `depthCap`/`rootMatch`/`crossCopy`
    // declaration. Deleting a duplicate must not delete the CONTRACT, and it does
    // not: it moves the parameter to the mode that keeps the answer.
    //
    // A parameter still declared here but accepted by no surviving mode would be
    // the ANLZ-001 defect in mirror image — so `maxDepth` and `file` are absent
    // from `allowed` too, and an attempt to pass one is refused as irrelevant by
    // the generic check above rather than half-accepted.
    void DEPTH_MODES
    void FILE_DISAMBIGUATION_MODES
    if (TARGET_REQUIRED_MODES.has(mode) && !target.trim())
      return textResult(`bb_analyze ${mode} requires a non-empty target`, true)

    // Staleness on every read mode — additive truth, rows flagged never
    // dropped, nothing silently re-indexed. Helper builds the shared envelope
    // from the batch freshness resolver.
    //
    // Latency budget: freshness resolution must stay under 5% of
    // handler latency. Project-wide modes (stats/complexity/test_mapping/
    // test_gaps/test_quality) would otherwise resolve O(all files) per call,
    // so they resolve a deterministic stride sample (cap below) and the
    // envelope is labeled freshnessMode "sampled" — the contract field that
    // exists exactly for this. Targeted modes (graph/dependencies/impact/
    // test_impact) are row-bounded by the traversal budget / limit and stay
    // "complete". Sampling is honest: the envelope counts describe the sample
    // actually resolved, and the S1 gate recomputes the same sample
    // independently to prove the counts correct-for-sample.
    const FRESHNESS_SAMPLE_CAP = 64
    const raw = await BrainDatabase.getRawInstance(projectId as any)
    const withFreshness = async (
      data: Record<string, unknown>,
      rows: Array<{ fileId?: string | null; filePath?: string | null }>,
      opts: { scope?: { kind: "file" | "dir"; path?: string }; onRows?: (statuses: Map<string, string>) => void; sample?: number } = {},
    ) => {
      // Measurement seam for the S1 latency-budget gate (BB_M35_SKIP_FRESHNESS=1
      // runs the handler WITHOUT freshness work). Not part of the public
      // contract; the gate measures with/without and asserts the delta < 5%.
      // Quarantined behind BB_TEST_HOOKS=1 — like the worker fixtures, a stray
      // env var must not silently degrade a production read path.
      if (process.env.BB_TEST_HOOKS === "1" && process.env.BB_M35_SKIP_FRESHNESS === "1") return textResult(JSON.stringify(data, null, 2))
      let resolved = rows
      let mode: "sampled" | "complete" = "complete"
      const cap = opts.sample
      if (cap && rows.length > cap) {
        const step = Math.ceil(rows.length / cap)
        resolved = rows.filter((_, i) => i % step === 0)
        mode = "sampled"
      }
      const detail = resolveRowsFreshnessDetailed(raw, projectId as any, resolved, { freshnessMode: mode })
      opts.onRows?.(detail.statuses)
      const text = JSON.stringify({ ...data, freshness: buildStalenessEnvelope(detail.summary, opts.scope ?? { kind: "dir" }) }, null, 2)
      return textResult(text)
    }
    // relative_path -> file id map for report rows that carry relative paths
    // (test-intel entries, dependency entries). Built lazily — graph modes pay
    // nothing for it. Keeps the resolver keyed on real brain_file rows so
    // "no-row" only means truth.
    let relMap: Map<string, string> | null = null
    const relToFileId = (): Map<string, string> => {
      if (!relMap) {
        relMap = new Map<string, string>()
        for (const r of raw.prepare("SELECT id, relative_path FROM brain_file WHERE project_id = ?").all(projectId) as Array<{ id: string; relative_path: string }>) {
          relMap!.set(r.relative_path, r.id)
        }
      }
      return relMap
    }
    const statusFor = (statuses: Map<string, string>, rel: string): string => {
      const fid = relToFileId().get(rel)
      return fid ? (statuses.get(fid) ?? "missing") : "no-row"
    }
    // Targeted rel->id lookup for SMALL row sets (breakdown, quality files,
    // affected files): one IN query instead of the full brain_file map.
    const relIdsFor = (rels: string[]): Map<string, string> => {
      const uniq = [...new Set(rels.filter(Boolean))]
      const map = new Map<string, string>()
      if (!uniq.length) return map
      const rows = raw.prepare(
        `SELECT id, relative_path FROM brain_file WHERE project_id = ? AND relative_path IN (${uniq.map(() => "?").join(",")})`,
      ).all(projectId, ...uniq) as Array<{ id: string; relative_path: string }>
      for (const r of rows) map.set(r.relative_path, r.id)
      return map
    }

    if (mode === "dependencies") {
      // The scope is normalized ONCE, here, and the NORMALIZED value goes to
      // both the engine and the denominator. Previously the engine stripped
      // trailing slashes and this count did not, so `filePath: "src/wide/"`
      // returned 20 of 68 files with `totalFiles: 0` and `truncated: false` —
      // a false statement of completeness, 48 files hidden. There is no second
      // copy of the rule to disagree with.
      const rawScope = args.filePath ? String(args.filePath) : undefined
      const scopePath = rawScope ? normalizeScopePath(rawScope) : null
      const deps = await getFileDependencies(projectId as any, { filePath: scopePath ?? undefined, limit: Number(args.limit ?? 20), includeTests: args.includeTests === true })
      const rows = deps.flatMap((d) => [
        { fileId: d.fileId },
        // Neither list ships a file id any more — a file id is
        // `<40-hex project id>:<relative path>`, so it repeated the path it sat
        // next to (56,540 of 121,340 bytes on a 20-file page of this repo's own
        // src). The path is the locator; resolve it to a row id here, once.
        ...d.dependencies.filter((x) => !x.external && x.resolution !== "unresolved").map((x) => ({ fileId: relToFileId().get(x.path) ?? null })),
        ...d.dependents.map((x) => ({ fileId: relToFileId().get(x.path) ?? null })),
      ])
      const first = deps[0]
      // Every other collection mode states how many items it returned; this
      // one returned 20 files of 90 with no summary at all. The total is
      // counted over the SCOPE — filePath is a path PREFIX, so the honest
      // denominator is the files under that prefix, not the whole project.
      // The denominator comes from the engine, which computed the rows with the
      // same normalization and the same segment boundary. A count written here
      // is a second opinion about the same question, and it is how the scope
      // came to disagree with itself.
      const totalFiles = await scopeFileCount(projectId as any, scopePath)
      return withFreshness(
        {
          dependencies: deps,
          // One provenance for the report. It used to be repeated on all 20
          // rows — the same engine, the same evidence class, the same
          // limitations — and that repetition was roughly a third of the
          // payload on a default call.
          provenance: dependencyPageProvenance(
            dependencyProvenance(projectId as any),
            { projectId: projectId as string, shown: deps.length, total: totalFiles },
          ),
          summary: {
            returned: deps.length,
            totalFiles,
            scope: scopePath,
            // ANLZ-003 (class fix): the same declaration the test-intel modes
            // now carry. `scope` alone says WHICH path was searched; this says
            // whether it matched anything, so a caller can tell a wrong path
            // from a project with no dependencies without cross-checking the
            // denominator.
            scopeEmpty: !!scopePath && deps.length === 0,
            truncated: deps.length < totalFiles,
            // Counted over the RETURNED page, and named as such: these are not
            // project totals.
            returnedInternalDependencies: deps.reduce(
              (n: number, d: any) => n + d.dependencies.filter((x: any) => !x.external).length,
              0,
            ),
            returnedInternalDependents: deps.reduce((n: number, d: any) => n + d.dependents.length, 0),
            pageLimit: Number(args.limit ?? 20),
            // ANLZ-005: the filter's state belongs on the answer, not only in the
            // per-file `testFilesExcluded` count. A caller must be able to see
            // whether the rows they are reading are the filtered or the complete
            // set without inferring it from a count.
            includeTests: args.includeTests === true,
          },
        },
        rows,
        {
          // A page over a path PREFIX is a directory scope even though `scope` on
          // the wire says "file" for both shapes: naming one file here told a
          // caller to reindex `src/wide/w0.ts` when the stale files were
          // `w4.ts`/`w5.ts` (measured). One returned file that IS the scope keeps
          // the file scope, because that is what the caller asked about.
          scope: scopePath
            ? deps.length === 1 && deps[0].file === scopePath
              ? { kind: "file", path: deps[0].file }
              : { kind: "dir", path: scopePath }
            : first
              ? { kind: "dir" }
              : undefined,
          onRows: (statuses) => {
            for (const d of deps as any[]) {
              d.stale = statuses.get(d.fileId) !== "fresh"
              for (const x of d.dependencies)
                if (!x.external && x.resolution !== "unresolved") x.stale = statuses.get(relToFileId().get(x.path) ?? "") !== "fresh"
              for (const x of d.dependents) x.stale = statuses.get(relToFileId().get(x.path) ?? "") !== "fresh"
            }
          },
        },
      )
    }
    if (mode === "stats") {
      const stats = await getProjectStats(projectId as any)
      const fileRows = raw.prepare("SELECT id FROM brain_file WHERE project_id = ? ORDER BY id").all(projectId) as Array<{ id: string }>
      return withFreshness(stats as unknown as Record<string, unknown>, fileRows.map((f) => ({ fileId: f.id })), { sample: 64 })
    }
    if (mode === "complexity") {
      const report = await analyzeComplexity(projectId as any, { scope: target ? "file" : "project", target: target || undefined })
      // Rows = the files actually visible in the breakdown (<=20): freshness
      // resolution bounded by output size, mode "complete" — no project-wide
      // sampling needed to flag what the user sees. Latency-budget verified.
      const relIds = relIdsFor((report.breakdown ?? []).map((b) => b.file))
      return withFreshness(
        report as unknown as Record<string, unknown>,
        (report.breakdown ?? []).map((b) => ({ fileId: relIds.get(b.file) ?? null })),
        { onRows: (statuses) => { for (const b of report.breakdown as any[]) b.stale = statuses.get(relIds.get(b.file) ?? "") !== "fresh" } },
      )
    }
    if (mode === "test_mapping") {
      const report = await testMapping(projectId as any, {
        filePath: args.filePath ? String(args.filePath) : undefined,
        maxResults: args.limit != null ? Number(args.limit) : undefined,
      })
      return withFreshness(
        report as unknown as Record<string, unknown>,
        report.entries.map((e) => ({ fileId: relToFileId().get(e.file) ?? null })),
        { sample: 64, onRows: (statuses) => { for (const e of report.entries as any[]) e.stale = statusFor(statuses, e.file) !== "fresh" } },
      )
    }
    if (mode === "test_gaps") {
      const report = await testGaps(projectId as any, {
        filePath: args.filePath ? String(args.filePath) : undefined,
        maxResults: args.limit != null ? Number(args.limit) : undefined,
      })
      return withFreshness(
        report as unknown as Record<string, unknown>,
        report.gaps.map((g) => ({ fileId: relToFileId().get(g.file) ?? null })),
        { sample: 64, onRows: (statuses) => { for (const g of report.gaps as any[]) g.stale = statusFor(statuses, g.file) !== "fresh" } },
      )
    }
    if (mode === "test_impact") {
      // This mode refuses `limit`, so the tool's walk ceiling IS its bound. The
      // graph engine applies no clock bound unless a caller asks for one, and
      // without this the one walking mode with no page size also declared no
      // reason for `truncated`.
      const report = await testImpact(projectId as any, target, { timeBudgetMs: ANALYZE_GRAPH_WALK_CEILING_MS })
      if (report.found) {
        const tests = [...report.directTests, ...report.indirectTests]
        return withFreshness(
          report as unknown as Record<string, unknown>,
          tests.map((t) => ({ fileId: relToFileId().get(t.testFile) ?? null })),
          { onRows: (statuses) => { for (const t of tests as any[]) t.stale = statusFor(statuses, t.testFile) !== "fresh" } },
        )
      }
      return textResult(JSON.stringify({ ...report, freshness: buildStalenessEnvelope({ fresh: 0, stale: 0, missing: 0, staleRatio: 0, freshnessMode: "complete" }, { kind: "dir" }) }, null, 2))
    }
    if (mode === "test_quality") {
      const pageLimit = Number(args.limit ?? 50)
      const report = await testQuality(projectId as any, { maxFiles: pageLimit, filePath: args.filePath ? String(args.filePath) : undefined })
      // `limit` bounds the ROWS the answer carries. The engine keeps its rows
      // complete (that is how a file with unread content reports unknown
      // dimensions instead of disappearing), so the page is cut here and the
      // summary states returned/totalFiles/truncated for THIS answer.
      const page = report.files.slice(0, pageLimit)
      const paged = {
        ...(report as unknown as Record<string, unknown>),
        files: page,
        summary: { ...report.summary, returned: page.length, totalFiles: report.files.length, truncated: report.files.length > page.length },
      } as unknown as Record<string, unknown>
      const relIds = relIdsFor(page.map((f) => f.relativePath))
      return withFreshness(
        paged,
        page.map((f) => ({ fileId: relIds.get(f.relativePath) ?? null })),
        { sample: 64, onRows: (statuses) => { for (const f of page as any[]) f.stale = statuses.get(relIds.get(f.relativePath) ?? "") !== "fresh" } },
      )
    }
    // ANLZ-017 caught this: the message listed all ELEVEN modes, including the
    // four ANLZ-016 retired, so a caller who omitted `mode` was handed a menu
    // with four items that no longer exist. It is DERIVED now — the same table
    // the schema enum comes from — because a hand-written mode list is a second
    // transcription of one fact and will drift on the next retirement.
    return textResult(`bb_analyze requires one of these modes: ${ANALYZE_MODES.join(", ")}`, true)
}
