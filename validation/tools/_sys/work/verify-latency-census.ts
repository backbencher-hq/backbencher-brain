// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the latency acceptance test for EVERY read tool, measured the
//   way the goal defines it: compiled `node bin/bb`, the startup of THIS batch
//   subtracted, and the host load recorded beside every number.
// WHICH TOOL IT SERVES — all read tools (the FAST ENOUGH acceptance test).
// WHERE ITS EVIDENCE LIVES — validation/tools/_sys/evidence/LATENCY-CENSUS.json.
//
// WHY IT EXISTS — "FAST ENOUGH" was in the goal from the start and had never been
//   measured across the suite. Individual rows measured individual tools, so a tool
//   could regress into the 5,000 ms work ceiling with nobody noticing, and an
//   `npx tsx` figure was explicitly REJECTED because it measures the shell.
//
// HOW THE NUMBER IS FORMED:
//   work = wall(compiled `node bin/bb ...`) - startup(`node bin/bb version`)
//   Startup is measured IN THE SAME BATCH, immediately before the tools, because it
//   drifts with host load — measured 0.86-0.89 s at load 2.1 and 2.86 s at load 14
//   in this campaign. Subtracting a remembered constant is what made two lanes
//   disagree by 3x over the same call.
//
// BUDGETS: 5,000 ms of work for every read tool; bb_health gets 2,000 ms.
//
// THIS IS A CENSUS, NOT A BENCHMARK. One run per tool, with the load recorded, is
//   enough to answer "is any read tool over its ceiling". It is NOT enough to claim
//   a percentile, and the output says so rather than implying more precision than
//   one sample carries.

import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../../../..")
const CORPUS = "<corpus-root>/bettercap"
const EVIDENCE = path.join(ROOT, "validation/tools/_sys/evidence/LATENCY-CENSUS.json")
const READ_BUDGET_MS = 5_000
const HEALTH_BUDGET_MS = 2_000

const failed: Array<{ args: string; message: string }> = []

const loadavg = () => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0])

/** One compiled CLI invocation, wall clock in ms. */
function timed(args: string[]): number {
  const started = process.hrtime.bigint()
  try {
    execFileSync("node", ["bin/bb", ...args], {
      cwd: ROOT,
      stdio: "ignore",
      timeout: 300_000,
      env: {
        ...process.env,
        BB_NO_AUTO_REFRESH: "1",
        BB_DATA_DIR: path.join(ROOT, ".bbdata-readonly"),
      },
    })
  } catch (error: any) {
    // A SWALLOWED FAILURE IS HOW THIS GATE WAS FIRST WRITTEN AND IT WAS VACUOUS:
    // ROOT resolved one level too high, every call ran from the wrong cwd, all of
    // them failed instantly, and the report read "startup 37 ms, every tool 0 ms
    // of work — PASS". A gate that cannot distinguish "fast" from "never ran" is
    // the SYS-021 class exactly. So a failure is now LOUD and is carried out to
    // the verdict rather than absorbed here.
    failed.push({ args: args.join(" "), message: String(error?.message ?? error).split("\n")[0].slice(0, 160) })
  }
  return Number((process.hrtime.bigint() - started) / 1_000_000n)
}

type Spec = { tool: string; args: Record<string, unknown> }

const SPECS: Spec[] = [
  { tool: "bb_search", args: { query: "ArpSpoofer", limit: 5 } },
  { tool: "bb_graph", args: { symbol: "AnyProxy" } },
  { tool: "bb_impact", args: { symbol: "AnyProxy" } },
  { tool: "bb_health", args: {} },
  { tool: "bb_cross_language", args: { symbol: "AnyProxy" } },
  { tool: "bb_analyze", args: { mode: "stats" } },
  { tool: "bb_doc", args: { mode: "symbol", target: "AnyProxy" } },
  { tool: "bb_visualize", args: { scope: "project" } },
  { tool: "bb_patterns", args: { scope: "all", limit: 20 } },
  { tool: "bb_ask", args: { query: "how does the http proxy strip ssl" } },
]

const loadBefore = loadavg()

// Startup: five runs, MEDIAN. The first is discarded as warm-up (page cache).
const startupRuns: number[] = []
for (let i = 0; i < 6; i++) startupRuns.push(timed(["version"]))
startupRuns.shift()
startupRuns.sort((a, b) => a - b)
const startupMs = startupRuns[Math.floor(startupRuns.length / 2)]

const rows: Array<Record<string, unknown>> = []
let over = 0
for (const spec of SPECS) {
  const budget = spec.tool === "bb_health" ? HEALTH_BUDGET_MS : READ_BUDGET_MS
  const wallMs = timed(["tool", spec.tool, "--dir", CORPUS, "--args", JSON.stringify(spec.args)])
  const workMs = wallMs - startupMs
  const within = workMs < budget
  if (!within) over++
  rows.push({ tool: spec.tool, wallMs, workMs, budgetMs: budget, withinBudget: within })
  console.log(
    `${within ? "ok  " : "OVER"} ${spec.tool.padEnd(20)} work=${String(workMs).padStart(5)} ms  wall=${String(wallMs).padStart(5)} ms  budget=${budget} ms`,
  )
}

const loadAfter = loadavg()

mkdirSync(path.dirname(EVIDENCE), { recursive: true })
writeFileSync(
  EVIDENCE,
  `${JSON.stringify(
    {
      measuredAt: new Date().toISOString(),
      corpus: CORPUS,
      method: "compiled node bin/bb; work = wall - startup(median of 5, same batch)",
      startupMs,
      startupRuns,
      loadBefore,
      loadAfter,
      caveat: "ONE run per tool. This answers 'is any read tool over its ceiling', not a percentile.",
      rows,
    },
    null,
    2,
  )}\n`,
)

// A CALL THAT FAILED IS NOT A FAST CALL. It is reported separately and fails the
// census, because the whole point of the number is that the tool answered.
if (failed.length > 0) {
  console.error(`\nFAIL — ${failed.length} call(s) did not run, so their timing is meaningless:`)
  for (const f of failed.slice(0, 5)) console.error(`  ${f.args} -> ${f.message}`)
}

console.log(
  `\nLATENCY CENSUS: ${over === 0 && failed.length === 0 ? "PASS" : `${over} OVER BUDGET, ${failed.length} FAILED CALL(S)`} — ${rows.length} read tools, startup ${startupMs} ms, load ${loadBefore} -> ${loadAfter}`,
)
process.exit(over === 0 && failed.length === 0 ? 0 : 1)
