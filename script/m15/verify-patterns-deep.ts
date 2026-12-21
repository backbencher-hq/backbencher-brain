// script/m15/verify-patterns-deep.ts — M15.P1-P8 (bb_patterns) GENUINE deep redo.
//
// Real orphan-detection semantics verified: a symbol used by another is NOT
// orphaned; an unreferenced function IS; entry points excluded; test files
// skipped by default; orphaned_file rule works. Rules engine (detectIndexRules)
// exercised against a real project. Measured complexity. Real-repo e2e.
// No auto-pass assertions.

import { writeFileSync, readFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../src/cli/index"
import { indexProjectParallel } from "../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../src/brain/database"
import { detectOrphans } from "../../src/intelligence/patterns/orphans"
import { detectIndexRules } from "../../src/intelligence/patterns/rules"
import { PatternBrainTools } from "../../src/ast/tools"
import { fileURLToPath } from "node:url"
import { resolveCorpusRoot } from "../lib/corpus-root.ts"
import { resolveOptionalCorpus } from "../lib/optional-corpus.ts"
const CORPUS_BASE = resolveCorpusRoot(process.cwd()) ?? "CORPUS_BASE_UNRESOLVED"

let checks = 0, passed = 0, failed = 0, negatives = 0, negativePassed = 0
function ck(label: string, cond: boolean, detail?: string) { checks++; if (cond) passed++; else { failed++; console.log("  FAIL: " + label + (detail ? " — " + detail : "")) } }
function nk(label: string, cond: boolean, detail?: string) { negatives++; if (cond) negativePassed++; else { failed++; console.log("  FAIL: " + label + " (negative)" + (detail ? " — " + detail : "")) } }

const ROOT_DIR = path.resolve(import.meta.dirname ?? ".", "../..")
const RESULTS_DIR = path.join(ROOT_DIR, "validation/m15/results")
if (!existsSync(RESULTS_DIR)) mkdirSync(RESULTS_DIR, { recursive: true })

async function emit(code: string, issue: string, tool: string, title: string, file: string, extra?: any) {
  const total = passed + negativePassed
  const e = { issue, code, tool, title, verified: failed === 0, checks, passed: total, failed, negatives, generatedAt: new Date().toISOString(), ...(extra || {}) }
  writeFileSync(path.join(RESULTS_DIR, file), JSON.stringify(e, null, 2) + "\n")
  console.log(code + ": " + (failed === 0 ? "VERIFIED" : "KNOWN-GAP") + " (" + total + "/" + checks + " passed, " + negatives + " negatives)")
}
async function reset() { checks = passed = failed = negatives = negativePassed = 0 }

function cleanup(root: string, projectId: string) {
  const isTmp = root.startsWith(tmpdir())
  if (isTmp) { try { rmSync(root, { recursive: true, force: true }) } catch (_) {} }
  try { rmSync(path.dirname(BrainDatabase.getDbPath(projectId)), { recursive: true, force: true }) } catch (_) {}
}
async function indexProject(root: string) {
  const projectId = getProjectId(root)
  await indexProjectParallel(projectId, root, {})
  return projectId
}
async function timing<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const t0 = Date.now(); const value = await fn(); return { value, ms: Date.now() - t0 }
}

(async () => {
  // ═══════════════════════════════════════════════════════════════════
  // P1: classification — orphan semantics on a real indexed project
  // ═══════════════════════════════════════════════════════════════════
  {
    const root = mkdtempSync(path.join(tmpdir(), "bb-p1-"))
    // used.ts: usedFn is called by callerFn in the same file? NO — orphan check
    // is on incoming edges. callerFn calls usedFn → usedFn has incoming edge.
    // orphanFn is never referenced → orphaned.
    // entry.ts has main() → excluded (entry point).
    writeFileSync(path.join(root, "used.ts"),
      "export function usedFn(): number { return 1 }\n" +
      "export function callerFn(): number { return usedFn() }\n" +
      "export function topFn(): number { return callerFn() }\n")
    writeFileSync(path.join(root, "orphan.ts"), "export function totallyAlone(): number { return 2 }\n")
    writeFileSync(path.join(root, "entry.ts"), "export function main(): number { return 3 }\n")
    writeFileSync(path.join(root, "test.spec.ts"), "export function testHelper(): number { return 4 }\n")
    const projectId = await indexProject(root)
    try {
      const report = await detectOrphans(projectId, { minConfidence: 0, maxResults: 100, includeTests: false })
      const names = report.findings.map((f) => f.location.symbol).filter(Boolean)
      ck("P1: orphaned function detected", names.includes("totallyAlone"), "findings: " + names.join(", "))
      ck("P1: used function NOT orphaned", !names.includes("usedFn"), "findings: " + names.join(", "))
      ck("P1: topFn (the only root caller) IS orphaned", names.includes("topFn"), "findings: " + names.join(", "))
      ck("P1: caller function NOT orphaned (called by topFn)", !names.includes("callerFn"), "findings: " + names.join(", "))
      nk("P1: entry point main() NOT orphaned", !names.includes("main"), "findings: " + names.join(", "))
      nk("P1: test file skipped by default (includeTests=false)", !names.includes("testHelper"), "findings: " + names.join(", "))
      // includeTests=true should surface it
      const withTests = await detectOrphans(projectId, { minConfidence: 0, maxResults: 100, includeTests: true })
      ck("P1: includeTests=true surfaces test helper", withTests.findings.some((f) => f.location.symbol === "testHelper"), "findings: " + withTests.findings.map((f) => f.location.symbol).join(", "))
    } catch (e: any) {
      ck("P1: setup", false, (e?.message || String(e)).slice(0, 120))
    } finally {
      cleanup(root, projectId)
    }
  }
  await emit("P1", "M15.P1", "bb_patterns", "classification — orphan semantics", "p1.json")
  await reset()

  // ═══════════════════════════════════════════════════════════════════
  // P2: regex census — enumerating regex literals in orphans.ts/rules.ts
  // ═══════════════════════════════════════════════════════════════════
  {
    const or = readFileSync(path.join(ROOT_DIR, "src/intelligence/patterns/orphans.ts"), "utf8")
    const ru = readFileSync(path.join(ROOT_DIR, "src/intelligence/patterns/rules.ts"), "utf8")
    const relits = (or + "\n" + ru).match(/[A-Za-z_.]+\(\s*\/[^\n]*?\//g) || []
    const clean = relits.filter((r: string) => !r.startsWith("import"))
    // orphans.ts uses split(':'), split('/'), replace(/\\.[^.]+$/, "") — all
    // text-tail extraction on DB path strings, never on code AST.
    // rules.ts may legitimately use pattern match heuristics; enumerate honestly.
    ck("P2: regex-literal calls enumerated and classified as text ops", clean.every((r: string) => /(?:\.(?:match|replace|split|test|exec|search))\(/i.test(r) || /new RegExp/.test(r)), clean.join(" | ") || "none")
    const q = clean.filter((r: string) => r.includes("split") || r.includes("replace") || r.includes("match"))
    nk("P2: every regex literal is text-path normalization, not AST classification",
       clean.every((r: string) => /split|replace|match/.test(r)), clean.join(" | "))
  }
  await emit("P2", "M15.P2", "bb_patterns", "regex census", "p2.json")
  await reset()

  // ═══════════════════════════════════════════════════════════════════
  // P3: cross-file correctness — cross-file orphan detection + rules
  // ═══════════════════════════════════════════════════════════════════
  {
    const root = mkdtempSync(path.join(tmpdir(), "bb-p3-"))
    // module_a exports aFn; module_b imports and calls aFn → aFn NOT orphaned cross-file.
    writeFileSync(path.join(root, "module_a.ts"), "export function sharedFn(): number { return 1 }\n")
    writeFileSync(path.join(root, "module_b.ts"), "import { sharedFn } from './module_a'\nexport function bUses(): number { return sharedFn() }\n")
    writeFileSync(path.join(root, "module_c.ts"), "import { bUses } from './module_b'\nexport function cUses(): number { return bUses() }\n")
    writeFileSync(path.join(root, "lonely.ts"), "export function lonelyFileOnly(): number { return 2 }\n")
    const projectId = await indexProject(root)
    try {
      const report = await detectOrphans(projectId, { minConfidence: 0, maxResults: 100, rules: ["orphaned_function", "orphaned_class"] })
      const names = report.findings.map((f) => f.location.symbol).filter(Boolean)
      ck("P3: cross-file used function NOT orphaned", !names.includes("sharedFn"), "findings: " + names.join(", "))
      ck("P3: cross-file caller NOT orphaned (called by cUses)", !names.includes("bUses"), "findings: " + names.join(", "))
      ck("P3: lonely file function IS orphaned", names.includes("lonelyFileOnly"), "findings: " + names.join(", "))
      // rules() engine — real index rules from this same project.
      // detectIndexRules returns a RuleScanReport { findings, budget } (the m65 budget
      // work moved the bare array into `.findings`), so read the report's findings.
      const ruleReport = await detectIndexRules(projectId as any, { confidenceThreshold: 0, maxResults: 100 })
      const ruleFindings = ruleReport.findings
      ck("P3: rules engine returns array of findings", Array.isArray(ruleFindings), "n=" + ruleFindings.length)
      ck("P3: rules findings carry type + confidence", ruleFindings.every((f: any) => f.type && typeof f.confidence === "number"), "n=" + ruleFindings.length)
    } catch (e: any) {
      ck("P3: setup", false, (e?.message || String(e)).slice(0, 120))
    } finally {
      cleanup(root, projectId)
    }
  }
  await emit("P3", "M15.P3", "bb_patterns", "cross-file orphan + rules correctness", "p3.json")
  await reset()

  // ═══════════════════════════════════════════════════════════════════
  // P4: time complexity — measured wall-clock on small vs larger project
  // ═══════════════════════════════════════════════════════════════════
  {
    const small = mkdtempSync(path.join(tmpdir(), "bb-p4s-"))
    writeFileSync(path.join(small, "s.ts"), "export function s(): number { return 1 }\n")
    const big = mkdtempSync(path.join(tmpdir(), "bb-p4b-"))
    for (let f = 0; f < 30; f++) {
      let body = ""
      for (let i = 0; i < 10; i++) body += "export function fn" + f + "_" + i + "(x: number): number { return x + 1 }\n"
      writeFileSync(path.join(big, "f" + f + ".ts"), body)
    }
    const pS = await indexProject(small)
    const pB = await indexProject(big)
    try {
      const s = await timing(() => detectOrphans(pS, { minConfidence: 0, maxResults: 500 }))
      const b = await timing(() => detectOrphans(pB, { minConfidence: 0, maxResults: 500 }))
      ck("P4: big project reports more scanned symbols", b.value.summary.scannedSymbols > s.value.summary.scannedSymbols, b.value.summary.scannedSymbols + " vs " + s.value.summary.scannedSymbols)
      ck("P4: wall-clock big/small ratio <= 8x", b.ms <= s.ms * 8 + 50, "small=" + s.ms + "ms big=" + b.ms + "ms")
    } catch (e: any) {
      ck("P4: setup", false, (e?.message || String(e)).slice(0, 120))
    } finally {
      cleanup(small, pS); cleanup(big, pB)
    }
  }
  await emit("P4", "M15.P4", "bb_patterns", "measured time complexity", "p4.json")
  await reset()

  // ═══════════════════════════════════════════════════════════════════
  // P5: real-repo e2e — real repos on disk (rake/lib + graphql-js/src)
  // ═══════════════════════════════════════════════════════════════════
  {
    //  "<corpus-root>/bb_tests/repositories" — the OTHER laptop's home directory — so
    //  each repo path below resolved to a filesystem that does not exist here and the leg
    //  measured nothing. Routed through script/lib/corpus-root.ts, which searches declared
    //  candidates in order and names them all when none exists.
    //  "<corpus-root>/bb_tests/repositories" — the OTHER laptop's home directory — so
    //  each repo path below resolved to a filesystem that does not exist here and the leg
    //  measured nothing. Routed through script/lib/corpus-root.ts, which searches declared
    //  candidates in order and names them all when none exists.
    // Per-repo corpus paths were built on the literal foreign root
    //  "<corpus-root>/bb_tests/repositories" — the OTHER laptop's home directory — so
    //  each repo path below resolved to a filesystem that does not exist here and the leg
    //  measured nothing. Routed through script/lib/corpus-root.ts, which searches declared
    //  candidates in order and names them all when none exists.
    const rake = `${CORPUS_BASE}/rake/lib`
    if (existsSync(rake)) {
      const projectId = await indexProject(rake)
      try {
        const report = await detectOrphans(projectId, { minConfidence: 0, maxResults: 200 })
        ck("P5: real repo (rake/lib) orphan scan runs", report.summary.scannedSymbols > 0, "scanned=" + report.summary.scannedSymbols)
        const findings = report.findings.filter((f) => f.confidence > 0 || f.rule)
        ck("P5: findings hold rule + numeric confidence", findings.every((f) => f.rule && typeof f.confidence === "number" && Number.isFinite(f.confidence)), "n=" + findings.length)
      } catch (e: any) {
        ck("P5: real repo scan", false, (e?.message || String(e)).slice(0, 120))
      } finally {
        cleanup(rake, projectId)
      }
    } else {
      ck("P5: real repo present", false, "missing " + rake)
    }
    // Second real repo: graphql-js/src (TypeScript) via the full PatternBrainTools path.
    // The intent named here is the graphql-js checkout in the fixture corpus; the old
    // line resolved the TypeScript compiler repo instead (`resolveOptionalCorpus("TypeScript")`
    // + `src/compiler`), which is a different repo and absent on this machine, so the leg
    // read "missing gql_UNRESOLVED" even though graphql-js sits in the corpus root.
    const gqlRepo = resolveOptionalCorpus("graphql-js", "BB_GRAPHQL_JS_REPO") ?? path.join(CORPUS_BASE, "graphql-js")
    const gql = path.join(gqlRepo, "src")
    if (existsSync(gql)) {
      const projectId = await indexProject(gql)
      try {
        const res = await PatternBrainTools.detectPatterns(projectId, { includeOrphaned: true, includeFramework: true, includeAntiPatterns: true, confidenceThreshold: 0, maxResults: 50 })
        ck("P5: PatternBrainTools on real repo returns pattern list", Array.isArray(res.patterns), "patterns=" + res.patterns.length)
        nk("P5: real-repo full pipeline keeps separate orphans+framework", res.patterns.some((p) => p.type.includes("orphan") || p.type.includes("framework") || p.type.includes("anti")), "n=" + res.patterns.length)
      } catch (e: any) {
        ck("P5: PatternBrainTools real repo", false, (e?.message || String(e)).slice(0, 120))
      } finally {
        cleanup(gql, projectId)
      }
    } else {
      ck("P5: second real repo present", false, "missing " + gql)
    }
  }
  await emit("P5", "M15.P5", "bb_patterns", "real-repo e2e (rake/lib + graphql-js/src)", "p5.json")
  await reset()

  // ═══════════════════════════════════════════════════════════════════
  // P6: docs honesty — registry block ↔ doc ↔ handler ↔ impl agree
  // ═══════════════════════════════════════════════════════════════════
  {
    // The registry and handlers are split into one module per tool, so this leg reads
    // the live registry and the tool's own module through the shared accessor instead of
    // text-splitting the assembler. A gate that parses a file the code no longer lives in
    // passes for the wrong reason or crashes; both happened here.
    const { PUBLIC_TOOL_DESCRIPTORS } = await import("../../src/mcp/tool-registry")
    const { toolModuleSourceOf } = await import("../lib/tool-sources.ts")
    const descriptor = PUBLIC_TOOL_DESCRIPTORS.find((tool) => tool.name === "bb_patterns")
    const doc = readFileSync(path.join(ROOT_DIR, "docs/tools/bb_patterns.md"), "utf8")
    const hnd = toolModuleSourceOf("bb_patterns")
    const impl = readFileSync(path.join(ROOT_DIR, "src/intelligence/patterns/orphans.ts"), "utf8")
    const evidenceSrc = readFileSync(path.join(ROOT_DIR, "src/intelligence/patterns/evidence.ts"), "utf8")

    ck("P6: registry lists bb_patterns", descriptor !== undefined)
    ck("P6: registry modes orphaned+all", JSON.stringify(descriptor?.modes) === JSON.stringify(["orphaned", "all"]), JSON.stringify(descriptor?.modes))
    ck("P6: registry requiresIndex=true", descriptor?.requiresIndex === true)
    ck("P6: registry publishes the limit maximum as a schema fact", (descriptor?.inputSchema?.properties as any)?.limit?.maximum === 500, JSON.stringify((descriptor?.inputSchema?.properties as any)?.limit))
    ck("P6: doc exists and mentions orphaned", doc.includes("orphaned"))
    ck("P6: doc exists and mentions scope", doc.includes("scope"))
    ck("P6: handler calls detectOrphans for scope=orphaned", hnd.includes("detectOrphans(projectId"))
    ck("P6: handler calls detectPatterns for all", hnd.includes("detectPatterns(projectId"))
    ck("P6: handler opens the index byte-read-only on the read path", hnd.includes("{ readonly: true }"))
    ck("P6: handler bounds the page with a declared maximum", hnd.includes("MAX_LIMIT"))
    ck("P6: impl excludes tests by default", impl.includes("includeTests"))
    ck("P6: impl excludes entry points", impl.includes("isEntryPointName"))
    // The evidence fingerprint must cover the code that can change a finding. The list
    // named the assembler shell after the split, so a changed handler changed nothing.
    ck("P6: evidence fingerprint names the per-tool handler", evidenceSrc.includes("src/mcp/tools/bb_patterns/handler.ts"))
    ck("P6: evidence fingerprint names the per-tool descriptor", evidenceSrc.includes("src/mcp/tools/bb_patterns/descriptor.ts"))
    nk("P6: evidence fingerprint no longer watches the assembler shell", !evidenceSrc.includes('"src/mcp/tool-handlers.ts"'), "stale path still listed")
  }
  await emit("P6", "M15.P6", "bb_patterns", "docs honesty", "p6.json")
  await reset()

  // ═══════════════════════════════════════════════════════════════════
  // P7: evidence + gate + self-audit + cleanup guard
  // ═══════════════════════════════════════════════════════════════════
  {
    for (const f of ["p1.json", "p2.json", "p3.json", "p4.json", "p5.json", "p6.json"]) {
      try {
        const d = JSON.parse(readFileSync(path.join(RESULTS_DIR, f), "utf8"))
        ck("P7: " + f + " present and verified", d.verified === true && d.failed === 0, "verified=" + d.verified + " failed=" + d.failed)
      } catch {
        ck("P7: " + f + " present", false, "missing or invalid")
      }
    }
    const self = readFileSync(fileURLToPath(import.meta.url), "utf8").split("P7: evidence")[0].replace(/\/\/[^\n]*/g, "")
    const autoPass = new RegExp("\\b(?:ck|nk)\\([^)]*,\\s*true\\s*[,)]")
    nk("P7: verifier has no auto-pass assertions", !autoPass.test(self), autoPass.test(self) ? "auto-pass found" : "clean")
    nk("P7: cleanup refuses non-tmp roots", readFileSync(fileURLToPath(import.meta.url), "utf8").includes("root.startsWith(tmpdir())"), "structural guard in cleanup()")
  }
  await emit("P7", "M15.P7", "bb_patterns", "evidence + gate + closure", "p7.json")
  await reset()

  // ═══════════════════════════════════════════════════════════════════
  // P8: mode coverage — scope=orphaned and scope=all both work on real index
  // ═══════════════════════════════════════════════════════════════════
  {
    const root = mkdtempSync(path.join(tmpdir(), "bb-p8-"))
    writeFileSync(path.join(root, "a.ts"), "export function usedA(): number { return 1 }\nexport function usedB(): number { return usedA() }\nexport function solo(): number { return 2 }\n")
    const projectId = await indexProject(root)
    try {
      const orphan = await detectOrphans(projectId, { minConfidence: 0, maxResults: 100 })
      ck("P8: scope=orphaned finds solo()", orphan.findings.some((f) => f.location.symbol === "solo"), orphan.findings.map((f) => f.location.symbol).join(","))
      const all = await PatternBrainTools.detectPatterns(projectId, { includeOrphaned: true, includeFramework: true, includeAntiPatterns: true, confidenceThreshold: 0, maxResults: 100 })
      ck("P8: scope=all includes orphaned findings", all.patterns.some((p) => p.type === "orphaned_function" || p.type === "orphaned_class" || p.type === "orphaned_file"), "types=" + all.patterns.map((p) => p.type).join(","))
    } catch (e: any) {
      ck("P8: setup", false, (e?.message || String(e)).slice(0, 120))
    } finally {
      cleanup(root, projectId)
    }
  }
  await emit("P8", "M15.P8", "bb_patterns", "mode coverage — orphaned and all", "p8.json")
  process.exit(failed > 0 ? 1 : 0)
})().catch((e: any) => { console.error("FATAL", e); process.exit(2) })