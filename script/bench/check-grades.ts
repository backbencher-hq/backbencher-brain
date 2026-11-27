#!/usr/bin/env node
// script/bench/check-grades.ts — find grades that were written against a stale answer key.
//
// WHY. A grade.json is a snapshot of a GRADER, not a property of a run. When the T3 answer key
// was corrected (test-d/ paths are tests, not source), every grade written before that fix kept
// the OLD expected set and nothing on disk marked it stale. Cells graded 0.667 by the old key
// were then read as "this task is hard" -- twice in one session -- when six of seven runs had
// already solved it exactly.
//
// `grade-t3.ts` now stamps `answer_key_sha256` (schema 2). This command compares each stored
// grade against the fingerprint the CURRENT task file would produce, so staleness is a
// mechanical finding rather than something a reader has to remember.
//
// USAGE
//   check-grades.ts [--project <dir>] [--work <dir>] [--json]
// Exit 0 when every grade is current, 3 when stale grades exist (they must be re-graded or
// excluded), 1 on error.

import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")

export function keyFingerprintOf(task: { id: string; expected_files: string[] }): string {
  return createHash("sha256")
    .update(JSON.stringify({ id: task.id, expected: [...task.expected_files].sort() }))
    .digest("hex")
}

interface Finding {
  runDir: string
  taskId: string
  stored: string | null
  current: string
}

function walkGrades(dir: string, out: string[]): void {
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    let st
    try {
      st = statSync(p)
    } catch {
      continue
    }
    if (st.isDirectory()) walkGrades(p, out)
    else if (name === "grade.json") out.push(p)
  }
}

function selfTest(): void {
  // In-module self-test, so a caller can verify the fingerprint is a REAL function of the key
  // without importing this file (importing it would run main()).
  const a = keyFingerprintOf({ id: "t", expected_files: ["a.ts", "b.ts"] })
  const b = keyFingerprintOf({ id: "t", expected_files: ["b.ts", "a.ts"] })
  const c = keyFingerprintOf({ id: "t", expected_files: ["a.ts", "c.ts"] })
  const d = keyFingerprintOf({ id: "t", expected_files: ["a.ts", "b.ts", "t/test-d.ts"] })
  const e = keyFingerprintOf({ id: "u", expected_files: ["a.ts", "b.ts"] })
  const ok = a === b && a !== c && a !== d && a !== e
  console.log(ok ? "OK" : `BAD ${JSON.stringify({ a, b, c, d, e })}`)
  process.exit(ok ? 0 : 1)
}

function main(): void {
  const argv = process.argv.slice(2)
  if (argv.includes("--self-test")) return selfTest()
  const get = (n: string, d: string): string => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? (argv[i + 1] ?? d) : d
  }
  const projectDir = path.resolve(REPO_ROOT, get("project", "benchmarks/typescript/project4"))
  const workDir = path.resolve(REPO_ROOT, get("work", "benchmarks/.work"))

  const tasksDir = path.join(projectDir, "tasks")
  const current = new Map<string, string>()
  for (const f of existsSync(tasksDir) ? readdirSync(tasksDir) : []) {
    if (!f.endsWith(".json")) continue
    const t = JSON.parse(readFileSync(path.join(tasksDir, f), "utf8")) as { id?: string; expected_files?: string[] }
    if (t.id && t.expected_files) current.set(t.id, keyFingerprintOf({ id: t.id, expected_files: t.expected_files }))
  }

  const gradeFiles: string[] = []
  walkGrades(workDir, gradeFiles)

  const stale: Finding[] = []
  const unknown: Finding[] = []
  let checked = 0
  for (const gf of gradeFiles) {
    let g: { task_id?: string; answer_key_sha256?: string }
    try {
      g = JSON.parse(readFileSync(gf, "utf8"))
    } catch {
      continue
    }
    if (!g.task_id) continue
    const cur = current.get(g.task_id)
    if (cur === undefined) continue
    checked++
    const stored = g.answer_key_sha256 ?? null
    if (stored === null) unknown.push({ runDir: path.dirname(gf), taskId: g.task_id, stored, current: cur })
    else if (stored !== cur) stale.push({ runDir: path.dirname(gf), taskId: g.task_id, stored, current: cur })
  }

  if (argv.includes("--json")) {
    console.log(JSON.stringify({ checked, stale, unstamped: unknown }, null, 2))
  } else {
    console.log(`check-grades: ${checked} grade(s) for tasks in ${path.relative(REPO_ROOT, projectDir)}`)
    if (stale.length === 0 && unknown.length === 0) console.log("  every grade matches the current answer key")
    if (stale.length > 0) {
      console.log(`  ${stale.length} STALE — graded against a different answer key:`)
      for (const s of stale.slice(0, 20)) console.log(`    ${path.relative(REPO_ROOT, s.runDir)} (${s.taskId})`)
    }
    if (unknown.length > 0) {
      console.log(`  ${unknown.length} UNSTAMPED (schema 1, written before fingerprinting) — re-grade to know:`)
      for (const s of unknown.slice(0, 20)) console.log(`    ${path.relative(REPO_ROOT, s.runDir)} (${s.taskId})`)
    }
    if (stale.length === 0 && unknown.length > 0)
      console.log("  unstamped grades cannot be trusted or rejected without re-grading")
  }
  process.exit(stale.length > 0 ? 3 : 0)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
