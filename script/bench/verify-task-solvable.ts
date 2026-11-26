#!/usr/bin/env node
// script/bench/verify-task-solvable.ts — the agent's workspace must CONTAIN the failing tests.
//
// THE DEFECT THIS GUARDS, and it invalidated two whole waves.
//
// A task's prompt says "some tests currently fail: <names>". For that to be a solvable task,
// those tests must exist in the tree the agent is given. They did not: `run-arm` built its
// `testFiles` overlay by filtering `golden.files` for test-looking paths, and `golden.files`
// holds SOURCE files only -- so the filter returned [] for every task, every time.
//
// Measured on t1-rewind-e9074f0: the prompt names "abort listener is removed when job is
// completed"; `grep -r` over the agent's pristine tree returns nothing. The agent's own
// reasoning says "the test doesn't exist in the current test files ... maybe it's hidden" and
// it then guesses. A correct agent cannot pass that task. This is independent of (and worse
// than) the answer-key contamination: even a perfectly isolated run was unsolvable.
//
// So this check asserts, for every task, BOTH directions:
//   1. the task declares the test files its fix touches (`_testFiles`), and
//   2. after materialising the task's BASE tree and applying that overlay, every name in
//      `grade.must_pass` actually appears in the tree.
//
// USAGE
//   verify-task-solvable.ts [--project <project.json>] [task.json ...]
// Exit 0 when every task is solvable, 1 otherwise.

import { existsSync, readFileSync, readdirSync, rmSync, mkdtempSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { materializeTask } from "./lib/materialize.ts"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")

interface Task {
  id: string
  project?: string
  origin?: { base_revision?: string; fix_revision?: string }
  golden: { files: string[]; patch: string; tests_patch?: string | null }
  grade: { must_pass: string[] }
  _testFiles?: string[]
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git") continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

function main(): void {
  const args = process.argv.slice(2)
  const projIdx = args.indexOf("--project")
  const projectPath = projIdx >= 0 ? path.resolve(args[projIdx + 1]) : null
  const rest = args.filter((a, i) => a !== "--project" && i !== projIdx + 1)
  const taskPaths = rest.length > 0
    ? rest.map((a) => path.resolve(a))
    : readdirSync(path.join(REPO_ROOT, "benchmarks", "typescript", "project1", "tasks"))
        .filter((f) => f.endsWith(".json"))
        .map((f) => path.join(REPO_ROOT, "benchmarks", "typescript", "project1", "tasks", f))

  let failed = 0
  for (const tp of taskPaths) {
    const task = JSON.parse(readFileSync(tp, "utf8")) as Task
    const proj = projectPath ?? path.join(path.dirname(path.dirname(tp)), "project.json")
    const project = JSON.parse(readFileSync(proj, "utf8")) as { id: string; remote?: string; revision?: string }

    const declared = Array.isArray(task._testFiles) ? task._testFiles : []
    if (declared.length === 0) {
      console.log(`FAIL ${task.id}: task declares no _testFiles, so the runner cannot put the failing tests in the workspace`)
      failed++
      continue
    }

    const dest = mkdtempSync(path.join(tmpdir(), `solvable-${task.id.slice(0, 12)}-`))
    try {
      materializeTask({
        cacheDir: path.join(REPO_ROOT, "benchmarks", ".work", "cache"),
        project: project as never,
        task: task as never,
        testFiles: declared,
        dest,
      })
      const files = walk(dest)
      const names = task.grade.must_pass
      const missing = names.filter((n) => !files.some((f) => readFileSync(f, "utf8").includes(n)))
      if (missing.length > 0) {
        console.log(`FAIL ${task.id}: ${missing.length}/${names.length} must_pass test(s) ABSENT from the agent's workspace: ${missing.slice(0, 3).join(" | ")}`)
        failed++
      } else {
        console.log(`ok   ${task.id}: all ${names.length} must_pass test(s) present in the workspace (${declared.length} test file(s) overlaid)`)
      }
    } finally {
      rmSync(dest, { recursive: true, force: true })
    }
  }
  if (failed > 0) {
    console.log(`\nverify-task-solvable: ${failed} task(s) UNSOLVABLE as written`)
    process.exit(1)
  }
  console.log("\nverify-task-solvable: every task is solvable")
}

main()
