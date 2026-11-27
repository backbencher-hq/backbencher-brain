#!/usr/bin/env node
// script/bench/discriminating.ts — which T3 tasks can still register an improvement?
//
// WHY THIS EXISTS. 79% of the graded cells in the execa corpus recovered the exact file set.
// A task already solved four times out of five cannot register an improvement: both arms press
// against the ceiling and any difference between them is noise. The five-arm comparison still
// produced A 0.952 vs C 0.929 and there was a temptation to read it as a result -- it is a
// measurement of a saturated instrument.
//
// This was discovered slowly, after two wrong claims, because nothing on disk answered the
// question "is this task capable of moving?". It is cheap to answer: count the valid cells and
// the perfect ones.
//
// A task is:
//   CEILING        >= 80% of its valid cells are perfect, and at least 3 cells exist
//   DISCRIMINATING fewer than 80% perfect, with at least 3 cells
//   THIN           fewer than 3 cells -- not enough evidence to classify
//
// USAGE
//   discriminating.ts [--project <dir>] [--work <dir>] [--json] [--quiet]

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")

export type Verdict = "CEILING" | "DISCRIMINATING" | "THIN"

export interface TaskState {
  task: string
  expectedFiles: number
  cells: number
  perfect: number
  zeroBb: number
  verdict: Verdict
}

/** Classify from counts, so the rule is testable without touching the filesystem. */
export function classify(cells: number, perfect: number): Verdict {
  if (cells < 3) return "THIN"
  return perfect / cells >= 0.8 ? "CEILING" : "DISCRIMINATING"
}

function walk(dir: string, name: string, out: string[]): void {
  if (!existsSync(dir)) return
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e)
    let st
    try {
      st = statSync(p)
    } catch {
      continue
    }
    if (st.isDirectory()) walk(p, name, out)
    else if (e === name) out.push(p)
  }
}

export function measure(projectDir: string, workDir: string): TaskState[] {
  const tasksDir = path.join(projectDir, "tasks")
  const tasks: { id: string; expected_files: string[] }[] = []
  for (const f of existsSync(tasksDir) ? readdirSync(tasksDir) : []) {
    if (!f.endsWith(".json")) continue
    try {
      const t = JSON.parse(readFileSync(path.join(tasksDir, f), "utf8"))
      if (t.id && Array.isArray(t.expected_files)) tasks.push(t)
    } catch {
      /* unreadable task */
    }
  }

  const grades: string[] = []
  walk(workDir, "grade.json", grades)

  const out: TaskState[] = []
  for (const t of tasks) {
    let cells = 0
    let perfect = 0
    let zeroBb = 0
    for (const g of grades) {
      const runDir = path.dirname(g)
      let rec: { task_id?: string; status?: string; bb_usage?: { calls?: number } }
      let gr: { task_id?: string; f1?: number }
      try {
        rec = JSON.parse(readFileSync(path.join(runDir, "run-record.json"), "utf8"))
        gr = JSON.parse(readFileSync(g, "utf8"))
      } catch {
        continue
      }
      if ((rec.task_id ?? gr.task_id) !== t.id) continue
      if (rec.status !== "valid") continue
      if (typeof gr.f1 !== "number") continue
      cells++
      if (gr.f1 === 1) perfect++
      if (!(rec.bb_usage?.calls ?? 0)) zeroBb++
    }
    out.push({
      task: t.id,
      expectedFiles: t.expected_files.length,
      cells,
      perfect,
      zeroBb,
      verdict: classify(cells, perfect),
    })
  }
  return out.sort((a, b) => a.task.localeCompare(b.task))
}

function main(): void {
  const argv = process.argv.slice(2)
  if (argv.includes("--self-test")) {
    const cases: [number, number, Verdict][] = [
      [10, 10, "CEILING"],
      [10, 8, "CEILING"],
      [10, 7, "DISCRIMINATING"],
      [4, 3, "DISCRIMINATING"], // 75% perfect is below the bar
      [3, 3, "CEILING"],
      [2, 0, "THIN"],
      [0, 0, "THIN"],
    ]
    let bad = 0
    for (const [c, p, want] of cases) {
      const got = classify(c, p)
      if (got !== want) {
        console.log(`BAD cells=${c} perfect=${p} got=${got} want=${want}`)
        bad++
      }
    }
    console.log(bad === 0 ? "OK" : `BAD ${bad} case(s)`)
    process.exit(bad === 0 ? 0 : 1)
  }

  const get = (n: string, d: string): string => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? (argv[i + 1] ?? d) : d
  }
  const projectDir = path.resolve(REPO_ROOT, get("project", "benchmarks/typescript/project4"))
  const workDir = path.resolve(REPO_ROOT, get("work", "benchmarks/.work"))
  const states = measure(projectDir, workDir)

  if (argv.includes("--json")) {
    console.log(JSON.stringify(states, null, 2))
    return
  }
  const ceilings = states.filter((s) => s.verdict === "CEILING")
  const disc = states.filter((s) => s.verdict === "DISCRIMINATING")
  const thin = states.filter((s) => s.verdict === "THIN")
  if (!argv.includes("--quiet")) {
    console.log(`${states.length} task(s) in ${path.relative(REPO_ROOT, projectDir)}`)
    console.log(`  DISCRIMINATING ${disc.length}   CEILING ${ceilings.length}   THIN ${thin.length}`)
    for (const s of states) {
      const pct = s.cells ? `${Math.round((100 * s.perfect) / s.cells)}%` : "—"
      console.log(
        `  ${s.verdict.padEnd(14)} ${s.task.padEnd(24)} files=${String(s.expectedFiles).padStart(2)} cells=${String(s.cells).padStart(2)} perfect=${pct.padStart(4)} zero-bb=${s.zeroBb}`,
      )
    }
    if (disc.length === 0) {
      console.log("\n  NO TASK CAN REGISTER AN IMPROVEMENT. Every measured task is at ceiling or too thin.")
      console.log("  An arm comparison on this corpus measures a saturated instrument, not the tool.")
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main()
