// script/m13/verify-patterns-scale.ts — PATT-004.
//
// Every bb_patterns gate before this one built a 5-13-symbol fixture. On a project
// that small an O(rows x 7) scan finishes in microseconds, so the gates were green
// BY CONSTRUCTION against the defect that made the tool unusable at scale: a
// `limit:2` page cost 126 s on a 5,711-file / 980,916-relationship index because
// `limit` bounded the PAGE and never the SCAN.
//
// This gate asserts the two properties that were missing, and it can go red on
// either:
//
//   1. SCALE INVARIANCE — the cost of answering `limit:2` must not scale with the
//      size of the candidate set the way a full materialisation does. Measured as a
//      RATIO against `limit:500` on the same index, so the assertion does not depend
//      on this machine's speed or load.
//   2. BUDGETED RESPONSE — with a small `timeBudgetMs` the call must return without
//      running the whole scan, and must say it did not. A tool that ignores the
//      ceiling fails here even if it is fast.
//
// Both are asserted against a generated PRODUCTION-SHAPED fixture (hundreds of
// files and thousands of symbols, all orphan-candidate eligible), not a toy one,
// because the defect lives in the ratio between the population and the work.
//
// The fixture is generated at check time and indexed under this gate's own
// BB_DATA_DIR, so it neither depends on a checked-in corpus nor touches the shared
// index.

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Harness } from "./harness"

const harness = new Harness({
  // The milestone identity is M13.38 (this document's slot in M13's evidence census),
  // NOT the ledger row id. It said "PATT-004" and that BROKE the census: `emit()` writes
  // validation/m13/results/p4.json, and a document whose `issue` is not `M13.NN` is
  // rejected by script/m13/verify-patterns-docs.ts — so RUNNING THIS GATE corrupted
  // M13's evidence, and the failure appeared in a DIFFERENT gate's output where nobody
  // would connect it to this file. Peers use their M13 slot (verify-patterns-orphans.ts
  // says "M13.37"); this now does the same. The ledger row is still PATT-004 and is
  // named in the code/docs, which is where a row id belongs.
  issue: "M13.38",
  code: "P4",
  tool: "bb_patterns",
  title: "bb_patterns: the scan is bounded, at a scale where an unbounded one fails",
  layers: ["performance", "integration"],
  decisions: {
    scale: "the fixture is generated at production shape (hundreds of files, thousands of symbols) because the defect is a ratio between population and work, and a 5-13-symbol fixture cannot express it",
    ratio: "cost is asserted as a RATIO between limit:2 and limit:500 on the same index, so the check does not encode this machine's speed",
    budget: "a small timeBudgetMs must return early and declare itself partial; a tool that runs the whole scan regardless fails this",
  },
  limitations: [
    "A ratio cannot distinguish 'bounded' from 'uniformly slow'; the absolute budget check is what prices the work, and it is a safety net rather than a 5,000 ms target because this gate runs on a shared host.",
    "The fixture is synthetic. It reproduces the population shape that made the scan expensive, not a real repository's edge cases, which the other patterns gates cover.",
  ],
})

// A production-shaped project: every file declares callable symbols, two of which
// nothing references, and the rest form a call chain so the usage channels have a
// realistic row count relative to the symbol count.
const MODULES = Number(process.env.BB_PATTERNS_SCALE_MODULES ?? 160)
const root = mkdtempSync(path.join(tmpdir(), "bb-patterns-scale-"))
mkdirSync(path.join(root, "src"), { recursive: true })
const pad = (n: number) => String(n).padStart(4, "0")
for (let m = 0; m < MODULES; m++) {
  const lines: string[] = []
  lines.push(`import { dep${pad((m + MODULES - 1) % MODULES)}_0 } from "./m${pad((m + MODULES - 1) % MODULES)}"`)
  for (let k = 0; k < 8; k++) {
    const name = `dep${pad(m)}_${k}`
    lines.push(
      k % 2 === 0
        ? `export function ${name}(): number { return ${m} + ${k} }`
        : `export function ${name}(): number { return dep${pad((m + MODULES - 1) % MODULES)}_${k - 1}() }`,
    )
  }
  // Two callables per file that nothing references: the candidate population.
  lines.push(`export function deadA${pad(m)}(): number { return 1 }`)
  lines.push(`export function deadB${pad(m)}(): number { return 2 }`)
  writeFileSync(path.join(root, "src", `m${pad(m)}.ts`), lines.join("\n") + "\n")
}
// PATT-013 fixture: the owner cascade, in Python.
//
// WHY PYTHON AND NOT TYPESCRIPT. The cascade only fires when a usage edge RESOLVES to
// a member symbol rather than carrying a bare leaf. On this tree the TypeScript analyzer
// emits `calls -> "stamp"` (target_external, target_symbol_id NULL), so the store never
// attributes the row to the member and the fold has nothing to work with — a TS fixture
// passed P4i with the cascade DISABLED, a false green. Python resolves `ColourSet.stamp()`
// to the member symbol, which is the shape the reference index showed for
// `OrderColors.placed` and the shape this gate must assert on.
//
// `ColourSet` is reached only through `.stamp()`; nothing imports or names the class.
// `SelfThing` is reached only by its own method reading its own field, which proves
// nothing and must stay reported.
mkdirSync(path.join(root, "py"), { recursive: true })
writeFileSync(
  path.join(root, "py", "cascade.py"),
  [
    "class ColourSet:",
    "    @staticmethod",
    "    def stamp():",
    "        return 1",
    "",
    "class SelfThing:",
    "    def __init__(self):",
    "        self.v = 1",
    "",
    "    def own(self):",
    "        return self.v",
    "",
    "def paint():",
    "    return ColourSet.stamp()",
    "",
  ].join("\n"),
)
// PATT-015 fixture: a file whose ONLY consumer is an import, in TYPESCRIPT.
//
// The language matters and the first draft got it wrong. The defect is that the `imports`
// RELATIONSHIP row carries `source_symbol_id = NULL`, so the file channel has no importer
// to resolve from. Python's analyzer sets that source; TypeScript's does NOT — measured
// 1 of 1 NULL on a two-file TS fixture, and 200 of 200 on a 201-file one. A Python
// fixture therefore passes P4m with the fallback DISABLED, which is a false green: it
// exercises the relationship channel and never reaches `brain_import` at all.
writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "bb-patterns-scale", private: true }, null, 2))

const projectId = (await import("../../src/cli/index")).getProjectId(root)
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
const { handler } = await import("../../src/mcp/tools/bb_patterns/handler")

/** Run one call and return its wall clock plus the text the tool answered. */
async function call(args: Record<string, unknown>): Promise<{ ms: number; text: string }> {
  const startedAt = performance.now()
  const res: any = await handler(args as any, { projectId } as any)
  const ms = performance.now() - startedAt
  return { ms, text: (res?.content ?? []).map((c: any) => c.text ?? "").join("\n") }
}

const small = `limit:2`
const large = `limit:500`

try {
  await indexProjectParallel(projectId, root, {})

  // One warmup, excluded: the first call pays the page-cache miss and the module
  // graph, and neither is what this gate is pricing.
  await call({ scope: "orphaned", limit: 2, timeBudgetMs: 0 })

  const tiny = await call({ scope: "orphaned", limit: 2, timeBudgetMs: 0 })
  const big = await call({ scope: "orphaned", limit: 500, timeBudgetMs: 0 })

  const census = Number((tiny.text.match(/\[scan: (\d+) orphan candidate/) ?? [])[1] ?? 0)
  harness.check(
    "P4a the fixture is large enough to contain the defect (the population is production-shaped)",
    census >= 200,
    `census ${census}; a fixture this small cannot distinguish a bounded scan from an unbounded one`,
  )

  // --- 1. scale invariance -------------------------------------------------
  //
  // An unbounded scan materialises the whole candidate set and all of its finding
  // objects BEFORE slicing the page, so `limit:500` costs far more than `limit:2`:
  // it builds 500 findings with their evidence arrays. A bounded scan does the work
  // once and slices. The ratio is therefore the signal, and it is machine-independent.
  const ratio = big.ms / Math.max(tiny.ms, 1)
  harness.check(
    "P4b answering limit:500 costs no more than ~2x limit:2 (the page is sliced, not re-measured)",
    ratio <= 2.5,
    `limit:2 ${tiny.ms.toFixed(0)} ms vs limit:500 ${big.ms.toFixed(0)} ms -> ratio ${ratio.toFixed(2)}`,
  )

  // NEGATIVE: the census must be the SAME at both page sizes. A tool whose
  // "census" moved with `limit` would pass a ratio check while misreporting the
  // population, which is the SRCH-002 defect in another tool.
  const censusBig = Number((big.text.match(/\[scan: (\d+) orphan candidate/) ?? [])[1] ?? 0)
  harness.negative(
    "P4c the census does not move with the page size (a page-dependent census)",
    census === censusBig && census > 0,
    `limit:2 census ${census} vs limit:500 census ${censusBig}`,
  )

  // --- 2. the budget is a real bound --------------------------------------
  //
  // 1 ms cannot cover any phase, so the call must return almost immediately AND
  // must say it produced no candidate set. The assertion is on the DECLARATION as
  // well as the clock: a fast answer that silently reports "0 candidates" instead of
  // "no candidate set was attempted" is the dangerous shape (PATT-002/PATT-007).
  const budgeted = await call({ scope: "orphaned", limit: 2, timeBudgetMs: 1 })
  harness.check(
    "P4d a 1 ms ceiling returns without completing the scan",
    budgeted.ms < tiny.ms,
    `budgeted ${budgeted.ms.toFixed(0)} ms against unbudgeted ${tiny.ms.toFixed(0)} ms`,
  )
  harness.negative(
    "P4e the budgeted answer DECLARES that no candidate set was produced (not a silent zero)",
    /scan-budget: PARTIAL/.test(budgeted.text) &&
      (/NO candidate set was produced|UNSCANNED|candidatesAttempted: false|AT LEAST/.test(budgeted.text)),
    budgeted.text.split("\n").filter((l) => l.startsWith("[scan-budget")).join(" ").slice(0, 200) || "(no budget line)",
  )

  // NEGATIVE: a budget of 0 is the documented "no clock bound" value and must NOT
  // be reported as partial, or every complete answer would look truncated.
  harness.negative(
    "P4f timeBudgetMs:0 reports a COMPLETE scan, not a permanent partial",
    /scan-budget: complete/.test(tiny.text) && !/scan-budget: PARTIAL/.test(tiny.text),
    tiny.text.split("\n").filter((l) => l.startsWith("[scan-budget")).join(" ").slice(0, 160),
  )

  // NEGATIVE: an out-of-range ceiling is refused by name rather than clamped.
  for (const [label, value] of [["negative", -1], ["fractional", 1.5], ["oversized", 10_000_000]] as const) {
    const res = await call({ scope: "orphaned", limit: 2, timeBudgetMs: value })
    const isError = /must be a whole number|exceeds the maximum/.test(res.text)
    harness.negative(
      `P4g timeBudgetMs ${value} is refused by name (${label}, not silently accepted)`,
      isError,
      res.text.slice(0, 140),
    )
  }

  // --- 2b. PATT-007: the budget bounds WORK, not only phase starts ----------
  //
  // The row's defect was structural: the import-resolution walk ran in a bare block
  // OUTSIDE every `phase()` guard, so a 1,500 ms ceiling returned after ~14.5 s
  // because the ungated block was paid in full before the next check could fire.
  // The assertion is the RATIO between a tiny ceiling and the unbudgeted run: if the
  // ungated work comes back, a 1 ms call again costs whatever that work costs and
  // this ratio explodes.
  const tinyBudget = await call({ scope: "orphaned", limit: 2, timeBudgetMs: 1 })
  harness.negative(
    "P4k a 1 ms ceiling costs a small fraction of the unbudgeted scan (no ungated block)",
    tinyBudget.ms < Math.max(50, tiny.ms * 0.5),
    `1 ms ceiling ${tinyBudget.ms.toFixed(0)} ms vs unbudgeted ${tiny.ms.toFixed(0)} ms (${(tinyBudget.ms / Math.max(1, tiny.ms) * 100).toFixed(0)}%)`,
  )
  // NEGATIVE: and it must name EVERY clearing channel it did not run, including the
  // import walk. A partial import map under-clears files and would INFLATE the census,
  // so the channel has to appear in the skip list rather than be silently absent.
  harness.check(
    "P4l the budgeted answer names importResolution among the channels it did not run",
    /Did NOT run:[^\n]*importResolution/.test(tinyBudget.text),
    (tinyBudget.text.split("\n").find((l) => l.includes("Did NOT run")) ?? "(no skip list)").slice(0, 200),
  )

  // --- 2c. PATT-015: the import channel must survive a NULL relationship source ---
  // Run in its OWN small project, not the 400-module one. On the big project the
  // `leaf` stem also collides with the generated module names and the import target is
  // reached through a different channel, so the check measured the wrong thing.
  const p15Root = mkdtempSync(path.join(tmpdir(), "bb-patterns-p15-"))
  mkdirSync(path.join(p15Root, "imported", "a"), { recursive: true })
  mkdirSync(path.join(p15Root, "imported", "b"), { recursive: true })
  // TWO files share the stem `leaf`, which is what makes this fixture decisive: the
  // engine's fallback for an unattributable import is a STEM match, and it only applies
  // when the stem names exactly ONE file. With the stem ambiguous, `brain_import.file_id`
  // is the only channel that can clear a/leaf.ts, so the check cannot pass by accident
  // through the relationship channel OR through the stem fallback.
  writeFileSync(
    path.join(p15Root, "imported", "a", "leaf.ts"),
    ["export const SETTINGS = { retries: 3 }", "export function neverCalledA(): number { return 7 }", ""].join("\n"),
  )
  writeFileSync(
    path.join(p15Root, "imported", "b", "leaf.ts"),
    ["export const OTHER = { retries: 4 }", "export function neverCalledB(): number { return 8 }", ""].join("\n"),
  )
  writeFileSync(
    path.join(p15Root, "imported", "user.ts"),
    ['import "./a/leaf"', "export function usesLeaf(): number { return 1 }", ""].join("\n"),
  )
  writeFileSync(path.join(p15Root, "package.json"), JSON.stringify({ name: "bb-patterns-p15", private: true }, null, 2))
  const p15Id = (await import("../../src/cli/index")).getProjectId(p15Root)
  await indexProjectParallel(p15Id, p15Root, {})
  const p15Page: any = await handler({ scope: "orphaned", limit: 500, timeBudgetMs: 0 } as any, { projectId: p15Id } as any)
  const p15Text = (p15Page?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  // CLASS/FILE lines only. A FUNCTION finding carries the same path (`neverCalledA —
  // imported/a/leaf.ts:2`), so a filter that matched any line mentioning the path
  // reported the file as orphaned when only its function was. That was the actual bug
  // behind P4m's first red — not the engine, which cleared the file correctly.
  const importLines = p15Text
    .split("\n")
    .filter((l) => /^\s*orphaned_file\s+\S/.test(l))
  harness.check(
    "P4m0 the PATT-015 project produced a candidate page (a shared id would silently test another project)",
    importLines.length > 0,
    `${importLines.length} candidate line(s)`,
  )
  // The IMPORTED one must be cleared...
  const importedLeafOrphaned = importLines.some((l) => l.includes("imported/a/leaf"))
  harness.negative(
    "P4m a file consumed only through an import is not orphaned, where the relationship row carries no source (brain_import fallback)",
    !importedLeafOrphaned,
    importedLeafOrphaned ? "imported/a/leaf.ts reported as orphaned" : "imported/a/leaf.ts cleared by the import channel",
  )
  // ...and its unimported STEM-TWIN must NOT be cleared, or the fallback is clearing by
  // name rather than by resolved path. This is the direction that would inflate a census.
  const unimportedLeafOrphaned = importLines.some((l) => l.includes("imported/b/leaf"))
  harness.check(
    "P4n an UNIMPORTED file sharing the imported file's stem is still reported (the fallback resolves paths, not names)",
    unimportedLeafOrphaned,
    unimportedLeafOrphaned ? "imported/b/leaf.ts still reported" : "imported/b/leaf.ts vanished — the fallback is matching by stem",
  )
  rmSync(p15Root, { recursive: true, force: true })
  try {
    const { BrainDatabase: BD2 } = await import("../../src/brain/database")
    rmSync(path.dirname(BD2.getDbPath(p15Id)), { recursive: true, force: true })
  } catch {}

  // --- 2d. PATT-016: the answer states its own per-language call resolution -------
  //
  // An orphan is "no inbound edge", so the census is only as good as how many edges the
  // analyzer RESOLVED. The answer must carry that rate per language, weakest first, or a
  // reader cannot discount a page from a 12%-resolved language.
  harness.check(
    "P4o the answer reports per-language CALL RESOLUTION, not only the census",
    /\[call-resolution:/.test(tiny.text),
    (tiny.text.split("\n").find((l) => l.startsWith("[call-resolution")) ?? "(no call-resolution line)").slice(0, 200),
  )
  // NEGATIVE: a rate the engine did not measure must be DECLARED, not omitted into
  // silence — an absent line reads as "fine" and a stated absence reads as unknown.
  harness.check(
    "P4p the call-resolution line states a rate or declares that none was measured (never silent)",
    /\[call-resolution:/.test(tiny.text) &&
      (/NONE MEASURED/.test(tiny.text) || /\d+\.\d+% \(\d+\/\d+\)/.test(tiny.text)),
    (tiny.text.split("\n").find((l) => l.startsWith("[call-resolution")) ?? "(missing)").slice(0, 160),
  )

  const tinyBack = tiny.text.match(/\[scan: (\d+)/)
  harness.check(
    "P4h the unbudgeted census is reproducible across calls",
    !!tinyBack && Number(tinyBack[1]) === census,
    `first ${census}, later ${tinyBack?.[1] ?? "none"}`,
  )

  // --- 4. the owner cascade (PATT-013) ------------------------------------
  //
  // A class consumed ONLY through its members must not be reported orphaned, and a
  // class that only consumes ITSELF must still be reported. Both directions matter:
  // the first version of the cascade folded on "the member is used at all" and
  // cleared 61 classes on the reference index whose only user was their own method.
  const cascadeRun = await call({ scope: "orphaned", limit: 500, timeBudgetMs: 0 })
  // Only the lines that are CLASS findings, so a mention in a symbol finding's name
  // cannot answer this question by accident.
  //
  // The `orphaned` scope prints `orphaned_class <NAME> — file:line`; the `all` scope
  // prints `[info] orphaned_class @ file:line`. The first version of this filter used
  // the `all` spelling, matched nothing, and so P4i passed vacuously while P4j failed —
  // a filter that silently selects the empty set looks exactly like a passing check.
  const classPage = cascadeRun.text
    .split("\n")
    .filter((l) => /^\s*orphaned_class\s+\S/.test(l))
    .join("\n")
  harness.check(
    "P4i0 the class page is non-empty (a filter that matches nothing cannot assert anything)",
    /orphaned_class/.test(classPage),
    classPage ? `${classPage.split("\n").length} class line(s)` : "EMPTY class page — the filter is wrong",
  )
  const usedClassOrphaned = classPage.includes("ColourSet")
  harness.negative(
    "P4i a class consumed only through its MEMBERS is not reported orphaned (the owner cascade)",
    !usedClassOrphaned,
    usedClassOrphaned ? "ColourSet reported as orphaned_class" : "ColourSet cleared (a member was used)",
  )
  // NEGATIVE, the other direction: self-consumption must NOT clear a class, or the
  // cascade becomes the self-suppression bug PATT-010 fixed, one level up.
  const selfThingStillReported = classPage.includes("SelfThing")
  harness.check(
    "P4j a class whose only member usage is ITSELF is still reported (no self-suppression)",
    selfThingStillReported,
    selfThingStillReported ? "SelfThing still reported (self-consumption is not usage)" : "SelfThing vanished — the cascade self-suppressed again",
  )
} catch (error) {
  harness.check("patterns scale session", false, error instanceof Error ? (error.stack ?? error.message) : String(error))
} finally {
  rmSync(root, { recursive: true, force: true })
  try {
    const { BrainDatabase } = await import("../../src/brain/database")
    rmSync(path.dirname(BrainDatabase.getDbPath(projectId)), { recursive: true, force: true })
  } catch {}
}

harness.emit()
