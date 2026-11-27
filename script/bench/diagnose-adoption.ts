#!/usr/bin/env node
// script/bench/diagnose-adoption.ts — WHY does an agent skip 16 working tools?
//
// THE QUESTION. Across every clean wave, bb-mounted arms made 0 bb calls in the task turn.
// That is not a benchmark result, it is a product defect: an un-invoked tool cannot be
// measured, so no effect size means anything until this is understood. Reading arm C's own
// reasoning showed the agent never ONCE considered bb -- no mention of the product, the tools,
// the index, the graph or impact, across 15 thinking blocks and 51 tool calls. It did not
// reject bb; it never saw it.
//
// Rather than guess which of four plausible mechanisms it is, this runs the SAME task under
// controlled prompt interventions and counts what the agent actually does. Each variant
// isolates one mechanism, so a result can be attributed rather than narrated:
//
//   baseline     the manual block exactly as the benchmark ships it ("prefer these tools")
//   imperative   an explicit mandate as the FIRST text in the prompt, stating the order of
//                operations (call bb before reading a file)
//   named        the manual, plus the task restated in the vocabulary the tool is built for
//                ("what breaks if X changes" -> bb_impact)
//   no-manual    bb mounted, no manual block: is the manual load-bearing at all?
//
// The measurement is ADOPTION, not score: did the agent call any bb tool, how many times, and
// which one first. A score is meaningless while adoption is zero; adoption is what must move.
//
// USAGE
//   diagnose-adoption.ts --task <task.json> --variant <name> [--rep 1]
//   diagnose-adoption.ts --task <task.json> --matrix

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")

type Variant = "baseline" | "imperative" | "named" | "no-manual"
const ALL: Variant[] = ["baseline", "imperative", "named", "no-manual"]

/**
 * The wave name for one (variant, rep) pair. Exported because it is load-bearing, not cosmetic.
 *
 * MEASURED: the wave was `DIAG<variant>` with no rep, and run-arm begins by wiping its run
 * directory, so `--rep 2` silently DESTROYED the rep-1 evidence -- two runs that had scored
 * f1=1.000 were replaced by later, unrelated attempts and the matrix on disk no longer matched
 * the traces beside it. Exactly the defect already fixed in run-wave, repeated here because this
 * file was written after that lesson and did not apply it. `selftest.sh` now asserts that two
 * reps of one variant can never collide, which needs this function callable without running an
 * agent.
 */
export function waveName(variant: string, rep: number): string {
  return `DIAG${variant.replace(/-/g, "")}-r${rep}`
}

/** The intervention texts. Kept short and separable so a result can be attributed. */
function intervention(v: Variant, manual: string, taskPrompt: string): string {
  switch (v) {
    case "baseline":
      return `${manual}\n---\n\n${taskPrompt}`
    case "no-manual":
      return taskPrompt
    case "imperative":
      return (
        `STOP. Before you read a single file or run a single shell command, you MUST call ` +
        `bb_search once for the main symbol in this task. The repository is already indexed ` +
        `for you; reading files first is the slow path and is not acceptable here.\n\n` +
        `${manual}\n---\n\n${taskPrompt}`
      )
    case "named":
      return (
        `${manual}\n---\n\n${taskPrompt}\n\n` +
        `Note: this is exactly the question bb_impact is built to answer. Consider calling ` +
        `bb_impact on the symbol being changed before deciding which files are involved.`
      )
  }
}

function adoptionOf(tracePath: string): { bb: number; host: number; first: string | null; tools: Record<string, number> } {
  let bb = 0
  let host = 0
  let first: string | null = null
  const tools: Record<string, number> = {}
  if (!existsSync(tracePath)) return { bb, host, first, tools }
  for (const raw of readFileSync(tracePath, "utf8").split("\n")) {
    if (!raw.trim().startsWith("{")) continue
    let e: { type?: string; tool?: string }
    try {
      e = JSON.parse(raw)
    } catch {
      continue
    }
    if (e.type !== "tool_call") continue
    const t = String(e.tool ?? "")
    tools[t] = (tools[t] ?? 0) + 1
    if (first === null) first = t
    if (t.startsWith("mcp__bb__")) bb++
    else host++
  }
  return { bb, host, first, tools }
}

function main(): void {
  const argv = process.argv.slice(2)
  const get = (n: string): string | null => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? argv[i + 1] ?? null : null
  }
  const taskArg = get("task")
  if (!taskArg) {
    console.error("diagnose-adoption: --task <task.json> is required")
    process.exit(2)
  }
  const taskPath = path.resolve(taskArg)
  const task = JSON.parse(readFileSync(taskPath, "utf8")) as { id: string; prompt: string }
  const projectDir = path.dirname(path.dirname(taskPath))
  const taskPrompt = readFileSync(path.join(projectDir, task.prompt), "utf8")
  const manualPath = path.join(REPO_ROOT, "benchmarks", "spec", "manual-block.md")
  const manual = existsSync(manualPath) ? readFileSync(manualPath, "utf8") : ""

  const variants: Variant[] = argv.includes("--matrix") ? ALL : [(get("variant") as Variant) ?? "baseline"]
  const rep = Number(get("rep") ?? "1")

  const outDir = path.join(REPO_ROOT, "benchmarks", ".work", "DIAG")
  mkdirSync(outDir, { recursive: true })
  const stageDir = path.join(outDir, "prompts")
  mkdirSync(stageDir, { recursive: true })

  const results: Array<Record<string, unknown>> = []
  for (const v of variants) {
    // ONE run-arm per variant, into its own wave, so two variants can never share a run dir.
    // THE WAVE NAME MUST CARRY THE REP, or a repeat DESTROYS the earlier run -- see waveName().
    const wave = waveName(v, rep)
    const promptFile = path.join(stageDir, `${wave}.txt`)
    writeFileSync(promptFile, intervention(v, manual, taskPrompt))

    const r = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, "node_modules", ".bin", "tsx"),
        path.join(HERE, "run-arm.ts"),
        "--task", taskPath,
        "--arm", "C",
        "--embedding-arm", "C0",
        "--wave", wave,
        "--prompt-override", promptFile,
      ],
      { cwd: REPO_ROOT, encoding: "utf8", timeout: 1_200_000, maxBuffer: 64 * 1024 * 1024 },
    )

    const waveRoot = path.join(REPO_ROOT, "benchmarks", ".work", wave, "runs")
    let tracePath = ""
    const entries = existsSync(waveRoot)
      ? (spawnSync("ls", [waveRoot], { encoding: "utf8" }).stdout ?? "").split("\n").filter(Boolean)
      : []
    if (entries[0]) tracePath = path.join(waveRoot, entries[0], "trace.ndjson")

    const a = adoptionOf(tracePath)
    console.log(
      `  ${v.padEnd(11)} bb=${String(a.bb).padStart(2)} host=${String(a.host).padStart(3)} first=${a.first ?? "none"} exit=${r.status}`,
    )
    results.push({
      variant: v,
      wave,
      bbCalls: a.bb,
      hostCalls: a.host,
      firstTool: a.first,
      tools: a.tools,
      exit: r.status,
      tracePath: path.relative(REPO_ROOT, tracePath),
    })
  }

  writeFileSync(path.join(outDir, `matrix-${task.id}-r${rep}.json`), JSON.stringify(results, null, 2) + "\n")
  const adopted = results.filter((r) => Number(r.bbCalls) > 0).length
  console.log(`\ndiagnose-adoption: ${adopted}/${results.length} variant(s) adopted bb on ${task.id}`)
}
// A MODULE, not just a script: selftest imports `waveName` to prove two reps cannot collide.
// Without this guard an import would launch agent runs as a side effect.
if (import.meta.url === `file://${process.argv[1]}`) main()
