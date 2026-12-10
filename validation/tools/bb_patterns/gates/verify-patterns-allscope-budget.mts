// validation/tools/bb_patterns/gates/verify-patterns-allscope-budget.mts — PATT-018.
//
// THE DEFECT THIS GATE EXISTS FOR.
//
// `bb_patterns` accepts `timeBudgetMs`, validates it, publishes it as a descriptor
// default of 60000, and renders `[scan-budget: …]` — for `scope=orphaned` only.
// The `scope=all` branch passed the budget to NEITHER engine and its renderer never
// appended a budget line, so:
//
//   node bin/bb tool bb_patterns --dir <SampleApp> --args '{"timeBudgetMs":1}'
//   -> ran 44,832 ms (Lead-measured) / 24.58-56.41 s (this lane), declared nothing
//
// while the control, `scope=orphaned` with the same 1 ms, returned in 4.49 s and
// printed `UNSCANNED — the 1 ms budget stopped the scan…`.
//
// A gate for this must fail on the ORIGINAL SHAPE, not merely observe that a fixed
// build is fast. So it asserts three independent things, each of which the pre-fix
// tree violates:
//
//   1. HONOURED — a 1 ms ceiling on `scope=all` must cost a small fraction of an
//      unbudgeted `scope=all` call on the SAME index. Stated as a RATIO, so the
//      assertion does not encode this host's speed or its load (this host measured
//      a load average of 16.9-20.9 on 8 cores while this gate was written).
//   2. DECLARED — that answer must carry a `[scan-budget: …]` line naming PARTIAL
//      and the phases that did not run, in the SAME vocabulary `scope=orphaned`
//      uses. A fast answer that says nothing is the silent-budget defect.
//   3. NOT A CLEAN PROJECT — when the ceiling stopped the scan, the answer must not
//      open with `patterns (0 found):`. That shape is indistinguishable from "this
//      project has no findings", which is the most expensive thing this tool can
//      get wrong.
//
// It uses a generated production-shaped fixture rather than the SampleApp index:
// a gate may not depend on a corpus another lane owns, and the ratio assertion
// needs the unbudgeted call to be expensive in a way the fixture controls.

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

// Hermetic: this gate indexes tmpdir fixtures and must not touch the shared index.
if (!process.env.BB_DATA_DIR) {
  console.error("BB_DATA_DIR is required: this gate indexes tmpdir fixtures and must not use the default data dir")
  process.exit(2)
}
// Pattern analysis never reads an embedding, and a configured provider would let the
// indexer's background drain write between the snapshots this gate times.
if (process.env.BB_EMBEDDING_DISABLED !== "1") process.env.BB_EMBEDDING_DISABLED = "1"
process.env.BB_NO_AUTO_REFRESH = "1"

let failures = 0
let checks = 0
let passed = 0
let negatives = 0
function check(label: string, value: boolean, detail = ""): void {
  checks++
  if (value) passed++
  if (value) console.log(`  ok: ${label}`)
  else { failures++; console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}
function negative(label: string, value: boolean, detail = ""): void {
  negatives++
  check(label, value, detail)
}

const root = mkdtempSync(path.join(tmpdir(), "bb-patterns-allbudget-"))

/** Build a project large enough that an unbudgeted scan is measurably expensive. */
function writeFixture(dir: string): void {
  // The fixture has to be big enough that the CEILING BITES, because the defect
  // being gated is a budget that never reached the engines. The first draft used
  // 120 modules / 1,440 symbols and the unbudgeted scan cost only 79 ms — so the
  // mutant was caught by the DECLARATION checks (A2/A4/A6) but A1's ratio was
  // 80%/not-decided, i.e. A1 could not fail for the right reason. 600 modules /
  // 7,200 callables makes the unbudgeted scan cost seconds, which is what makes
  // "the budget was honoured" a measurable claim rather than a rounding error.
  for (let i = 0; i < 2000; i++) {
    const body: string[] = []
    for (let j = 0; j < 12; j++) {
      body.push(`export function fn_${i}_${j}(a, b, c, d, e, f, g, h) {`)
      body.push(`  if (a) { if (b) { if (c) { if (d) { if (e) { if (f) { if (g) { return h } } } } } } }`)
      body.push(`  if (i_unused_${j}) { return a }`)
      body.push(`  return a + b + c + d + e + f + g + h`)
      body.push(`}`)
    }
    // A bystander declaration per module that nothing references, so the orphan
    // branch has a real candidate population to walk rather than an empty one.
    body.push(`export function bystander_${i}() { return ${i} }`)
    writeFileSync(path.join(dir, `mod_${i}.ts`), body.join("\n") + "\n")
  }
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "bb-patterns-allbudget", private: true }, null, 2))
}

async function main(): Promise<void> {
  if (!process.env.BB_DATA_DIR) return
  writeFixture(root)

  const projectId = (await import("../../../../src/cli/index")).getProjectId(root)
  const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
  const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")

  async function call(args: Record<string, unknown>): Promise<{ ms: number; text: string }> {
    const startedAt = performance.now()
    const res: any = await handler(args as any, { projectId } as any)
    const ms = performance.now() - startedAt
    return { ms, text: (res?.content ?? []).map((c: any) => c.text ?? "").join("\n") }
  }

  await indexProjectParallel(projectId, root, {})
  // One warmup, excluded: the first call pays the page-cache miss and the module
  // graph, and neither is what this gate is pricing.
  await call({ scope: "all", limit: 20, timeBudgetMs: 0 })

  const unbudgeted = await call({ scope: "all", limit: 20, timeBudgetMs: 0 })
  const budgeted = await call({ scope: "all", limit: 20, timeBudgetMs: 1 })

  // --- 1. HONOURED --------------------------------------------------------
  //
  // The pre-fix tree ignored the ceiling completely, so this ratio was ~1.0 (the
  // budgeted call cost the same as the unbudgeted one). The fixed tree's budgeted
  // call pays only the un-interruptible input statements.
  //
  // VACUITY GUARD FIRST. A ratio is only evidence if the denominator is big enough
  // to divide: on a 79 ms unbudgeted scan the first draft of this gate read "80%"
  // for a mutant and that number decided nothing. If the unbudgeted scan is cheap,
  // this gate has not measured the budget and says so instead of passing.
  check(
    "A0 the unbudgeted scan is expensive enough for a ratio to mean anything (vacuity guard)",
    unbudgeted.ms >= 400,
    `unbudgeted scope=all cost ${unbudgeted.ms.toFixed(0)} ms — below 400 ms the ratio cannot discriminate a budget from a no-op`,
  )
  const ratio = budgeted.ms / Math.max(unbudgeted.ms, 1)
  check(
    "A1 a 1 ms ceiling on scope=all costs a small fraction of an unbudgeted scope=all call",
    ratio <= 0.5,
    `budgeted ${budgeted.ms.toFixed(0)} ms vs unbudgeted ${unbudgeted.ms.toFixed(0)} ms -> ${(ratio * 100).toFixed(0)}%`,
  )

  // --- 2. DECLARED --------------------------------------------------------
  //
  // A forwarded budget the renderer cannot print is still a silent budget, so the
  // line itself is asserted, not just the clock.
  negative(
    "A2 the budgeted scope=all answer DECLARES PARTIAL in the [scan-budget] vocabulary",
    /\[scan-budget: PARTIAL/.test(budgeted.text),
    (budgeted.text.split("\n").find((l) => l.startsWith("[scan-budget")) ?? "(no budget line at all)").slice(0, 220),
  )

  // NEGATIVE: an unbudgeted call must NOT read as partial, or every complete answer
  // would look truncated and the declaration would carry no information.
  negative(
    "A3 timeBudgetMs:0 reports a COMPLETE scan, not a permanent partial",
    /\[scan-budget: complete/.test(unbudgeted.text) && !/\[scan-budget: PARTIAL/.test(unbudgeted.text),
    (unbudgeted.text.split("\n").find((l) => l.startsWith("[scan-budget")) ?? "(no budget line at all)").slice(0, 160),
  )

  // NEGATIVE: the skip list must NAME which branch was cut. The two engines share
  // phase names, so an unprefixed union would be ambiguous exactly where a reader
  // needs to know whether the orphan census or the rules page is short.
  negative(
    "A4 the PARTIAL line names the branch-prefixed phase(s) that did not run",
    /Did NOT run:[^\n]*(orphans:|rules:)/.test(budgeted.text),
    (budgeted.text.split("\n").find((l) => l.includes("Did NOT run")) ?? "(no skip list)").slice(0, 240),
  )

  // --- 3. NOT A CLEAN PROJECT --------------------------------------------
  negative(
    "A5 a budget-stopped scope=all scan does not print `patterns (0 found):`",
    !/^patterns \(0 found\):/m.test(budgeted.text),
    (budgeted.text.split("\n")[0] ?? "").slice(0, 200),
  )

  // --- 4. THE CENSUS IS A LOWER BOUND, AND SAYS SO -----------------------
  negative(
    "A6 a partial scope=all census is marked AT LEAST (a sample, not a set size)",
    /\[scan: \d+ finding\(s\) AT LEAST \(partial scan\)/.test(budgeted.text),
    (budgeted.text.split("\n").find((l) => l.startsWith("[scan:")) ?? "(no census line)").slice(0, 200),
  )

  // --- 5. THE CONTRACT STILL HOLDS WHEN COMPLETE -------------------------
  check(
    "A7 an unbudgeted scope=all scan still returns a real census and page",
    /\[scan: [1-9]\d* finding\(s\) across /.test(unbudgeted.text) && !/AT LEAST/.test(unbudgeted.text),
    (unbudgeted.text.split("\n").find((l) => l.startsWith("[scan:")) ?? "(no census line)").slice(0, 200),
  )
}

try {
  await main()
} catch (error) {
  check("patterns scope=all budget session", false, error instanceof Error ? (error.stack ?? error.message) : String(error))
} finally {
  rmSync(root, { recursive: true, force: true })
  try {
    const { BrainDatabase } = await import("../../../../src/brain/database")
    const projectId = (await import("../../../../src/cli/index")).getProjectId(root)
    rmSync(path.dirname(BrainDatabase.getDbPath(projectId)), { recursive: true, force: true })
  } catch {}
}

const verdict = failures === 0 ? "VERIFIED" : "KNOWN-GAP"
console.log(`\nP6: ${verdict} (${passed}/${checks} passed, ${negatives} negatives)`)
process.exit(failures === 0 ? 0 : 1)
