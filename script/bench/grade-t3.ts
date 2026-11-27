#!/usr/bin/env node
// script/bench/grade-t3.ts — grade a T3 localization answer as SET overlap, not as prose.
//
// WHY NOT REUSE grade.ts. A T1 grade runs a test suite: it needs a submission patch, a sandbox
// and minutes. A T3 answer is a LIST OF FILE PATHS, so the ground truth is the real commit's own
// file set and the score is set F1. That makes it cheap (seconds), immune to the flakiness that
// eats half the T1 cells, and directly measurable: navigation quality IS "did you find the right
// files", with no proxy involved.
//
// SCORING, and why precision is weighted equal to recall: an agent that names every file in the
// repository finds all the right ones and has told you nothing, so precision must count. F1 is
// the standard compromise and is reported alongside raw precision/recall so a reader is not
// asked to trust one number.
//
// USAGE
//   grade-t3.ts <runDir> <task.json>
// Writes <runDir>/grade.json and back-fills <runDir>/run-record.json, like grade.ts.

import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

interface Task {
  id: string
  expected_files: string[]
  excluded_test_files?: string[]
}

interface Record_ {
  runId?: string
  final_text?: string
  status?: string
  grade?: unknown
  [k: string]: unknown
}

/** Pull candidate paths out of free text. Tolerant on purpose: the agent may write a bulleted
 *  list, a table, or prose, and the grader must not fail because of formatting. */
export function extractPaths(text: string): string[] {
  const found = new Set<string>()
  // Anything that looks like a repo-relative source path, anywhere in the answer.
  const re = /(?:^|[\s`'"([])((?:[\w.@-]+\/)*[\w.@-]+\.(?:ts|tsx|js|jsx|mjs|cjs|d\.ts))(?=$|[\s`'"),\]:;]|\n)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    let p = m[1].trim()
    // Strip a leading ./ and any surrounding punctuation the regex could not see.
    p = p.replace(/^\.\//, "")
    if (p.length > 0) found.add(p)
  }
  return [...found]
}

/** Normalise to a comparable key: strip ./ and leading /; keep the repo-relative spelling. */
function norm(p: string): string {
  return p.replace(/^\.\//, "").replace(/^\/+/, "").trim()
}

export interface T3Grade {
  schemaVersion: 1
  task_id: string
  track: "T3-filemap"
  expected: string[]
  named: string[]
  true_positives: string[]
  missing: string[]
  invented: string[]
  precision: number
  recall: number
  f1: number
  score: 0 | 1
  /** Mirrors T1's grade.json, which verify-record cross-checks against the record. */
  success: boolean
  exact_set: boolean
  reason: string
}

export function gradeT3(answerText: string, task: Task): T3Grade {
  const expected = task.expected_files.map(norm)
  const namedRaw = extractPaths(answerText).map(norm)
  const named = [...new Set(namedRaw)]

  const expectedSet = new Set(expected)
  const namedSet = new Set(named)

  const truePositives = expected.filter((f) => namedSet.has(f))
  const missing = expected.filter((f) => !namedSet.has(f))
  const invented = named.filter((f) => !expectedSet.has(f))

  const precision = named.length === 0 ? 0 : truePositives.length / named.length
  const recall = expected.length === 0 ? 0 : truePositives.length / expected.length
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall)

  // BINARY for the arm comparison: naming exactly the right set. The continuous f1 is reported
  // beside it because a 5-of-6 answer and a 1-of-6 answer are not the same failure, and the
  // five-arm test needs a binary outcome to compare arms at all.
  const exactSet = missing.length === 0 && invented.length === 0
  // ── FINGERPRINT THE ANSWER KEY ────────────────────────────────────────────────────────────
  //
  // MEASURED DEFECT: a grade.json written before the answer-key fix contains `expected` from the
  // OLD key (which counted test-d/ paths as source files). Nothing on disk marked it stale, so
  // cells graded 0.667 by the old key were read as "this task is hard" -- twice in one session --
  // when six of seven runs had in fact solved it exactly. A number that looks consistent with its
  // neighbours is the hardest kind of wrong to notice.
  //
  // The fingerprint is of exactly the fields that determine the grade, so if any of them change
  // the stored grade is detectably stale rather than silently authoritative.
  const keyFingerprint = createHash("sha256")
    .update(JSON.stringify({ id: task.id, expected: [...expected].sort() }))
    .digest("hex")
  return {
    schemaVersion: 2,
    task_id: task.id,
    track: "T3-filemap",
    answer_key_sha256: keyFingerprint,
    expected,
    named,
    true_positives: truePositives,
    missing,
    invented,
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
    score: exactSet ? 1 : 0,
    success: exactSet,
    exact_set: exactSet,
    reason: exactSet
      ? "named exactly the changed source files"
      : `${missing.length} missing, ${invented.length} invented (f1=${f1.toFixed(3)})`,
  }
}

function main(): void {
  const runDir = path.resolve(process.argv[2] ?? "")
  const taskPath = path.resolve(process.argv[3] ?? "")
  if (!existsSync(runDir) || !existsSync(taskPath)) {
    console.error("grade-t3: usage: grade-t3.ts <runDir> <task.json>")
    process.exit(2)
  }
  const task = JSON.parse(readFileSync(taskPath, "utf8")) as Task
  const recPath = path.join(runDir, "run-record.json")
  const rec = JSON.parse(readFileSync(recPath, "utf8")) as Record_

  // The answer is the run's final text. record.final_text is written by run-arm; if a run
  // predates that field the trace is read instead, so a grade never silently scores an empty
  // answer as "named nothing" when the answer exists.
  let answer = typeof rec.final_text === "string" ? rec.final_text : ""
  if (answer.trim().length === 0 && existsSync(path.join(runDir, "trace.ndjson"))) {
    const lines = readFileSync(path.join(runDir, "trace.ndjson"), "utf8").split("\n")
    for (const line of lines) {
      if (!line.trim().startsWith("{")) continue
      try {
        const e = JSON.parse(line) as { type?: string; text?: string }
        if (e.type === "final" && typeof e.text === "string") answer = e.text
      } catch {
        /* ignore */
      }
    }
  }

  const g = gradeT3(answer, task)
  writeFileSync(path.join(runDir, "grade.json"), JSON.stringify(g, null, 2) + "\n")
  // The record must point AT its evidence. verify-record refuses a record whose grade does not
  // declare `grade_path`, because a score with no link to the file that justifies it is not
  // evidence -- exactly the failure mode this whole campaign exists to avoid. grade.ts writes
  // this shape for T1, so T3 writes the same shape rather than a second convention.
  rec.grade = {
    grade_path: "grade.json",
    success: g.score === 1,
    score: g.score,
    reason: g.reason,
    f1: g.f1,
    precision: g.precision,
    recall: g.recall,
    missing: g.missing,
    invented: g.invented,
    graded_at: new Date().toISOString(),
  }
  writeFileSync(recPath, JSON.stringify(rec, null, 2) + "\n")
  console.log(`graded T3: ${task.id} score=${g.score} f1=${g.f1} ${g.reason}`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
