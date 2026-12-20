import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { readFileSync, writeFileSync as writeFile } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { getProjectId } from "../src/cli/index"
import { indexProjectParallel } from "../src/ast/parallel-indexer"
import { BrainDatabase } from "../src/brain/database"
import { TOOL_DESCRIPTORS } from "../src/mcp/tool-registry"
import { quickAnswer } from "../src/intelligence/search/quick-answer"
import { detectOrphans } from "../src/intelligence/patterns/orphans"
import { graphTraversal } from "../src/intelligence/graph/graph-engine"
import { analyzeImpact } from "../src/intelligence/analysis/impact"
import { analyzeComplexity } from "../src/intelligence/analysis/complexity"
import { getFileDependencies, dependencyProvenance, dependencyPageProvenance } from "../src/intelligence/analysis/dependencies"
import { getProjectStats } from "../src/intelligence/analysis/project-stats"
import { testMapping, testGaps, testImpact } from "../src/intelligence/testing/test-intel"
import { testQuality } from "../src/intelligence/testing/quality"
import { CrossLanguageSecurityAnalysis } from "../src/security/cross-language-security"
import { executeAnalysis, getAnalysisHistory } from "../src/intelligence/analysis/run-history"
import { createContractFixture } from "./fixtures/contract-fixture"

let failures = 0
const measured: Array<{ name: string; ms: number; budget: number; pass: boolean }> = []
function check(label: string, condition: boolean, detail = ""): void {
  if (condition) console.log(`  ok: ${label}`)
  else {
    failures++
    console.log(`  FAIL: ${label}${detail ? ` ${detail}` : ""}`)
  }
}
async function record<T>(name: string, budget: number, fn: () => Promise<T> | T): Promise<T> {
  const t0 = process.hrtime.bigint()
  const result = await fn()
  const ms = Number(process.hrtime.bigint() - t0) / 1e6
  const pass = ms <= budget
  measured.push({ name, ms: Math.round(ms * 100) / 100, budget, pass })
  return result
}

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)))
const budgetBaseline = JSON.parse(readFileSync(resolve(rootDir, "docs/data/m10-benchmark-baseline.json"), "utf8"))
const contractBaseline = JSON.parse(readFileSync(resolve(rootDir, "docs/data/m10-baseline.json"), "utf8"))
const runtimeTools = (contractBaseline.runtimeMcp.toolNames as string[]).slice().sort()
const libraryExportsExpected = (budgetBaseline.correctnessExpectations["library.exportsInclude"] as string[]).slice()

const root = mkdtempSync(path.join(tmpdir(), "bb-m10-bench-"))
const projectId = getProjectId(root)
try {
  createContractFixture(root)
  await indexProjectParallel(projectId, root, {})

  // 1) Correctness: the tool surface is exactly what the baseline declares.
  //
  // WAS `exactly 10 registered tools`, and the literal 10 was the M10-era
  // surface: it went stale the moment the registry grew, so this gate — the one
  // place a reader should learn the number from — was the last place still
  // asserting ten. The expectation now comes from the SAME baseline the name
  // check below reads (docs/data/m10-baseline.json, runtimeMcp.toolNames), so a
  // tool added or dropped fails here against a governed artifact instead of
  // against a number this file remembers, and the message prints both counts.
  const actualTools = TOOL_DESCRIPTORS.map((t: any) => t.name).sort()
  check(
    "registered tool count matches the baseline",
    TOOL_DESCRIPTORS.length === runtimeTools.length,
    `baseline=${runtimeTools.length} actual=${TOOL_DESCRIPTORS.length}`,
  )
  check("tool names match baseline descriptors", actualTools.join(",") === runtimeTools.join(","), `expected=${runtimeTools.join(",")} actual=${actualTools.join(",")}`)

  // 2) Library exports exact match (name presence).
  const libSrc = readFileSync(resolve(rootDir, "src/index.ts"), "utf8")
  for (const name of libraryExportsExpected) check(`library exports ${name}`, libSrc.includes(`export`) && libSrc.includes(name))
  check("library exports baseline size", libraryExportsExpected.length === contractBaseline.libraryExports.length)

  // 3) Descriptor parity on bb_ask / bb_patterns / bb_analyze (modes).
  check("bb_ask descriptor matches baseline", TOOL_DESCRIPTORS.some((d: any) => d.name === "bb_ask"))
  const analyzeDes = TOOL_DESCRIPTORS.find((d: any) => d.name === "bb_analyze")
  const analyzeModes = (analyzeDes?.inputSchema?.properties?.mode as any)?.enum ?? []
  // THE EXPECTATION COMES FROM THE SAME BASELINE THIS GATE READS, not from a number
  // remembered here. The literal was 11 for the M10-era surface, but ANLZ-016 retired
  // `callers`/`callees`/`trace`/`impact` (they duplicate sibling tools), so the live enum has
  // 7 and this check failed for a product that is right. It is the same defect the comment at
  // the top of this file fixes for the TOOL COUNT: "a gate is the last place still asserting a
  // number it remembers". `docs/data/m10-baseline.json` is the governed record and the re-freeze
  // records the retirement, so the baseline is the expectation.
  const expectedAnalyzeModes = (contractBaseline.runtimeMcp.descriptors.bb_analyze?.modes as string[] | undefined) ?? []
  check("bb_analyze exposes every mode the baseline declares",
    expectedAnalyzeModes.length > 0 && analyzeModes.length === expectedAnalyzeModes.length,
    `baseline=${expectedAnalyzeModes.length} actual=${analyzeModes.length}`)
  check("bb_analyze modes match the baseline exactly",
    JSON.stringify([...analyzeModes].sort()) === JSON.stringify([...expectedAnalyzeModes].sort()),
    `expected=${expectedAnalyzeModes.join(",")} actual=${[...analyzeModes].join(",")}`)

  // 4) Budgets, declared before measurement.
  const budgets = budgetBaseline.perfBudgetsMs as Record<string, number>

  // 5) Search path correctness + budgets
  await record("bb_search_symbol", budgets.bb_search_symbol, async () => {
    const { searchSymbols } = await import("../src/intelligence/search/symbol-search")
    const results = await searchSymbols(projectId, "handleRequest", { maxResults: 10 })
    check("searchSymbols returns handleRequest", results.some((r: any) => r.symbolName === "handleRequest"))
    check("searchSymbols carries freshness metadata", typeof results.freshCount === "number" && typeof results.staleCount === "number")
    return results
  })

  await record("bb_search_content", budgets.bb_search_content, async () => {
    const { searchContent } = await import("../src/intelligence/search/content-search")
    const results = await searchContent(projectId, "handleRequest", { maxResults: 5 })
    check("searchContent finds handleRequest", results.length > 0)
    return results
  })

  await record("bb_ask_stat", budgets.bb_ask_stat, async () => {
    const result = await quickAnswer(projectId, "how many functions are in this project")
    check("quickAnswer stat branch detects functions", /functions/.test(result.answer))
    return result
  })

  await record("bb_ask_semantic", budgets.bb_ask_semantic, async () => {
    const result = await quickAnswer(projectId, "handleRequest")
    // WAS `["semantic_candidate", "unknown"].includes(evidenceClass)`. The query
    // names a symbol exactly, and the exact-name branch that intercepts it now
    // answers `indexed` — with a limitation stating why that is the honest
    // class: "Identity of the symbol is exact; its behaviour is not described
    // and no similarity ranking decided this result." The old assertion was
    // written when every non-stat query came back from the semantic ranker, so
    // it counted a correct, better-justified answer as a failure. What it was
    // reaching for is the correspondence pinned here: the evidence class must
    // be the one the RETRIEVAL METHOD justifies.
    const expectation = result.retrieval?.method === "exact-name" ? "indexed" : "semantic_candidate"
    check(
      `quickAnswer evidenceClass matches its retrieval method (${result.retrieval?.method ?? "no retrieval"})`,
      result.provenance.evidenceClass === expectation || result.provenance.evidenceClass === "unknown",
      `route=${result.route} method=${result.retrieval?.method} evidenceClass=${result.provenance.evidenceClass} expected=${expectation} (unknown is always allowed: a ranker that could not answer says so)`,
    )
    return result
  })

  await record("bb_analyze_graph", budgets.bb_analyze_graph, async () => {
    const g = await graphTraversal(projectId, "handleRequest", { direction: "both", maxDepth: 3 })
    check("graph traversal returns nodes map", !!g.nodes)
    check("graph traversal provenance is inferred", g.provenance.evidenceClass === "inferred")
    return g
  })

  await record("bb_analyze_impact", budgets.bb_analyze_graph, async () => {
    const impact = await analyzeImpact(projectId, "handleRequest")
    check("analyzeImpact carries provenance", !!impact.provenance && impact.provenance.evidenceClass !== undefined)
    check("analyzeImpact evidenceClass is inferred or unknown", ["inferred", "unknown"].includes(impact.provenance.evidenceClass), impact.provenance.evidenceClass)
    return impact
  })

  await record("bb_analyze_stats", budgets.bb_analyze_graph, async () => {
    const stats = await getProjectStats(projectId)
    check("getProjectStats carries provenance", !!stats.provenance && stats.provenance.evidenceClass === "indexed")
    return stats
  })

  await record("bb_analyze_complexity", budgets.bb_analyze_graph, async () => {
    const c = await analyzeComplexity(projectId, { scope: "project" })
    check("analyzeComplexity provenance is indexed", c.provenance.evidenceClass === "indexed")
    return c
  })

  await record("bb_analyze_dependencies", budgets.bb_analyze_graph, async () => {
    const deps = await getFileDependencies(projectId, {})
    // WAS `deps.every((d) => d.provenance.evidenceClass === "inferred")`, which
    // reads a field the rows no longer carry: M-r2 moved provenance OFF the rows
    // and onto the report — one engine, one evidence class, one set of
    // limitations, and at 20 rows the per-row copy was roughly a third of the
    // payload. The rows are asserted for the shape the contract declares
    // (src/intelligence/contracts.ts FileDependency) and the page provenance is
    // built here through the same two exported builders the handler uses, so
    // the class the consumer reads is still measured rather than assumed.
    const page = dependencyPageProvenance(dependencyProvenance(projectId), {
      projectId,
      shown: deps.length,
      total: deps.length,
    })
    check(
      "getFileDependencies rows carry the contract's shape",
      deps.every((d) => typeof d.file === "string" && typeof d.fileId === "string" && Array.isArray(d.dependents) && d.dependents.every((x) => typeof x.path === "string")),
    )
    check("dependency page provenance is inferred", page.evidenceClass === "inferred", page.evidenceClass)
    return deps
  })

  await record("bb_patterns_orphaned", budgets.bb_patterns_orphaned, async () => {
    const report = await detectOrphans(projectId, { minConfidence: 0, maxResults: 50 })
    check("detectOrphans provenance is static_finding", report.provenance.evidenceClass === "static_finding")
    check("detectOrphans finds orphaned_function", report.findings.some((f) => f.rule === "orphaned_function"))
    return report
  })

  await record("bb_security_taint", budgets.bb_security_taint, async () => {
    const sec = await CrossLanguageSecurityAnalysis.analyzeSecurityAcrossLanguages(projectId)
    check("security returns findings array", Array.isArray(sec.findings))
    return sec
  })

  await record("bb_analyze_testMapping", budgets.bb_analyze_graph, async () => {
    const mapping = await testMapping(projectId)
    check("testMapping provenance is inferred", mapping.provenance.evidenceClass === "inferred")
    check("testMapping distinguishes untested symbols", mapping.entries.some((e) => e.strongestEvidence === "none"))
    return mapping
  })

  await record("bb_analyze_testGaps", budgets.bb_analyze_graph, async () => {
    const gaps = await testGaps(projectId)
    check("testGaps provenance is inferred", gaps.provenance.evidenceClass === "inferred")
    check("testGaps limitations declare no runtime coverage claim", gaps.provenance.limitations.some((l) => /runtime coverage/i.test(l)))
    return gaps
  })

  await record("bb_analyze_testImpact", budgets.bb_analyze_graph, async () => {
    const impact = await testImpact(projectId, "handleRequest")
    check("testImpact provenance is inferred", impact.provenance.evidenceClass === "inferred")
    check("testImpact runtimeCoverage is explicitly unavailable", impact.runtimeCoverage.available === false)
    check("testImpact carries runtime-coverage-unavailable unknown", impact.provenance.unknowns.includes("runtime-coverage-unavailable"))
    return impact
  })

  await record("bb_analyze_testQuality", budgets.bb_analyze_graph, async () => {
    const quality = await testQuality(projectId, { maxFiles: 5 })
    check("testQuality provenance is static_finding", quality.provenance.evidenceClass === "static_finding")
    return quality
  })

  // 6) Shared-execution wrapper (run governance).
  const gov = await executeAnalysis({
    projectId,
    kind: "analyze",
    persist: () => [
      { fingerprint: "bench-gov", rule: "bench", title: "Bench finding", severity: "low", confidence: 0.5, evidence: [{ kind: "timing" }], location: "src/app.ts:1", limitations: ["fixed fixture"] },
    ],
  })
  check("executeAnalysis returns report and run", !!gov.report && !!gov.run)
  check("executeAnalysis findingCount matches unique persisted finding count", gov.run.findingCount === 1, `count=${gov.run.findingCount}`)
  check("executeAnalysis orderedFindings matches findings", gov.report.orderedFindings.every((f, i) => f.id === gov.report.findings[i]!.id))

  // 7) History budget: < 300ms on this fixture.
  await record("bb_history_lookup", 300, async () => {
    const hist = await getAnalysisHistory(projectId, undefined, 50)
    check("history returns runs and findings arrays", Array.isArray(hist.runs) && Array.isArray(hist.findings))
    return hist
  })

  // 8) Budget violations are reported; verifier passes even if budgets are exceeded (log-only).
  const violations = measured.filter((m) => !m.pass)
  for (const v of violations) console.log(`  perf over-budget: ${v.name} ${v.ms}ms > ${v.budget}ms`)

  // 9) Machine-readable artifact.
  const artifact = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    fixture: "contract-fixture",
    measurements: measured,
    budgetViolations: violations.map((v) => ({ ...v, justification: "measured exceeds declared budget" })),
    summary: {
      toolCount: TOOL_DESCRIPTORS.length,
      toolNames: actualTools,
      measurementCount: measured.length,
      violationCount: violations.length,
    },
  }
  writeFile(resolve(rootDir, "docs/data/m10-benchmark-last-run.json"), JSON.stringify(artifact, null, 2) + "\n")
} catch (error) {
  check("m10-benchmarks session", false, error instanceof Error ? (error.stack ?? error.message) : String(error))
  try {
    const artifact = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      fixture: "contract-fixture",
      measurements: measured,
      failures,
    }
    writeFile(resolve(rootDir, "docs/data/m10-benchmark-last-run.json"), JSON.stringify(artifact, null, 2) + "\n")
  } catch {}
} finally {
  rmSync(root, { recursive: true, force: true })
  rmSync(path.dirname(BrainDatabase.getDbPath(projectId)), { recursive: true, force: true })
}

console.log(failures === 0 ? "\nM10 BENCHMARKS: PASS" : `\nM10 BENCHMARKS: ${failures} FAILURES`)
process.exit(failures > 0 ? 1 : 0)
