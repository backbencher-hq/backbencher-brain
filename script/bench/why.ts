#!/usr/bin/env node
// script/bench/why.ts — WHY did bb not help? A mechanism analysis over transcripts already on disk.
//
// ── WHAT THIS IS FOR ──────────────────────────────────────────────────────────────────────────
//
// The paired measurement answers "did arm C beat arm A". It does not answer the question the
// owner actually asked: if bb did not help, IS THE PRODUCT USELESS, OR WAS IT NOT USED, OR WAS IT
// USED AND IGNORED? Those have completely different consequences — a product that is correct but
// ignored is a DELIVERY defect (fixable in the prompt/guidance); a product that returns nothing
// new is a VALUE defect (fixable only by targeting a different task shape); a product that helps
// and is overridden by cost is a COST defect.
//
// Every mechanism below is decided by counts parsed from the run records and transcripts, so this
// needs no model and no provider. It reads what agents actually did.
//
// ── THE MECHANISMS ───────────────────────────────────────────────────────────────────────────
//
//  M1 DELIVERY FAILURE   the agent never called bb, or called a tool that retrieves nothing
//  M2 CORRECT BUT IGNORED bb's answer contained a correct file the agent did not submit
//  M3 NO NEW INFORMATION bb returned only files the agent already had from its own reading
//  M4 TASK DOES NOT REWARD IT f1 is not predicted by whether bb's answer was right
//  M5 COST               arm C spent more steps/tokens for the same or worse answer
//  M6 PRODUCT UNSUITED   no cell shows a case grep could not reach and bb did
//
// USAGE
//   why.ts [--workdir benchmarks/.work] [--json] [--self-test]

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")

export interface TraceCall {
  tool: string
  /** Index in the ordered call list, so "before the answer" is measurable. */
  order: number
  input: string
  result: string
}

export interface CellFacts {
  arm: string
  task: string
  wave: string
  status: string
  f1: number | null
  calls: TraceCall[]
  bbCalls: TraceCall[]
  /** Text of the assistant's final answer, if one was captured. */
  finalText: string
  submittedFiles: string[]
}

/** bb tools that RETRIEVE something an agent can act on. bb_health is a liveness probe. */
/**
 * ── TOOL NAMES ARRIVE PREFIXED, AND THE FIRST VERSION MISSED EVERY CALL ──────────────────────
 *
 * MEASURED BUG IN THIS ANALYSIS. The first run reported "arm C never called bb at all -- 0 bb
 * calls across 42 cells", which is the single most dramatic possible finding and was pure fiction.
 * The transcripts name MCP tools as `mcp__bb__bb_search`, not `bb_search`, so every lookup below
 * missed and every count was zero.
 *
 * That is the same class of failure as the freshness regex and the wrong JSON field: a plausible,
 * alarming verdict produced by a parser that never matched. Normalising the prefix first is the
 * fix; asserting it is the selftest's job.
 */
export function normaliseTool(raw: string): string {
  // mcp__bb__bb_search -> bb_search ; mcp__bb__bb_health -> bb_health
  const m = /mcp__[a-z0-9_]+__(.+)$/i.exec(raw)
  return m ? m[1] : raw
}

const RETRIEVAL_TOOLS = new Set([
  "bb_search", "bb_ask", "bb_graph", "bb_impact", "bb_analyze",
  "bb_patterns", "bb_security", "bb_visualize", "bb_doc", "bb_cross_language",
])
const PROBE_TOOLS = new Set(["bb_health", "bb_annotations"])

function parseTrace(file: string): { calls: TraceCall[]; finalText: string } {
  const raw = readFileSync(file, "utf8")
  const calls: TraceCall[] = []
  const byId = new Map<string, TraceCall>()
  let finalText = ""
  let order = 0
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue
    let e: Record<string, unknown>
    try {
      e = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    const type = e["type"]
    if (type === "tool_call") {
      const id = String(e["callId"] ?? "")
      const c: TraceCall = {
        tool: normaliseTool(String(e["tool"] ?? "")),
        order: order++,
        input: JSON.stringify(e["input"] ?? {}).slice(0, 2000),
        result: "",
      }
      calls.push(c)
      if (id) byId.set(id, c)
    } else if (type === "tool_result") {
      const id = String(e["callId"] ?? "")
      const c = byId.get(id)
      if (c) c.result = JSON.stringify(e["result"] ?? "").slice(0, 200_000)
    } else if (type === "text") {
      finalText += String(e["text"] ?? "")
    }
  }
  return { calls, finalText }
}

/** File paths mentioned in a bb payload, normalised to repo-relative form. */
function filesInPayload(text: string): Set<string> {
  const out = new Set<string>()
  const re = /([A-Za-z0-9_./-]+\.(?:ts|js|mjs|cjs|d\.ts|json|md))/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.add(m[1].replace(/^\.\//, ""))
  return out
}

/** Files the agent had already opened/read before a given call order. */
function filesReadBefore(calls: TraceCall[], order: number): Set<string> {
  const out = new Set<string>()
  for (const c of calls) {
    if (c.order >= order) break
    if (!/^(read|grep|glob|bash)$/.test(c.tool)) continue
    for (const f of filesInPayload(c.input)) out.add(f)
    for (const f of filesInPayload(c.result.slice(0, 20_000))) out.add(f)
  }
  return out
}

export function collectCells(workDir: string): CellFacts[] {
  const cells: CellFacts[] = []
  for (const wave of existsSync(workDir) ? readdirSync(workDir) : []) {
    const runsDir = path.join(workDir, wave, "runs")
    if (!existsSync(runsDir)) continue
    for (const run of readdirSync(runsDir)) {
      const dir = path.join(runsDir, run)
      const recPath = path.join(dir, "run-record.json")
      const tracePath = path.join(dir, "trace.ndjson")
      if (!existsSync(recPath)) continue
      let rec: Record<string, unknown>
      try {
        rec = JSON.parse(readFileSync(recPath, "utf8")) as Record<string, unknown>
      } catch {
        continue
      }
      if (rec["status"] !== "valid") continue
      const grade = (rec["grade"] ?? {}) as Record<string, unknown>
      const f1 = typeof grade["f1"] === "number" ? (grade["f1"] as number) : null
      const { calls, finalText } = existsSync(tracePath)
        ? parseTrace(tracePath)
        : { calls: [], finalText: "" }
      const bbCalls = calls.filter((c) => c.tool.startsWith("bb_"))
      // The submitted file list is the fenced/paths answer: every .ts/.js path in the final text.
      const submittedFiles = [...filesInPayload(finalText)]
      cells.push({
        arm: String(rec["arm"] ?? ""),
        task: String(rec["task_id"] ?? ""),
        wave,
        status: String(rec["status"]),
        f1,
        calls,
        bbCalls,
        finalText,
        submittedFiles,
      })
    }
  }
  return cells
}

// ── M1: delivery failure ─────────────────────────────────────────────────────────────────────

export interface M1Result {
  cells: number
  cellsWithNoBb: number
  cellsWithRetrieval: number
  cellsWithProbeOnly: number
  totalBbCalls: number
  retrievalCalls: number
  probeCalls: number
  /** Calls that happened AFTER the agent had already read files (i.e. late, confirmation) */
  lateCalls: number
  earlyCalls: number
  byTool: Record<string, number>
  verdict: string
}

export function m1(cells: CellFacts[]): M1Result {
  const c = cells.filter((x) => x.arm === "C")
  const byTool: Record<string, number> = {}
  let noBb = 0
  let withRetrieval = 0
  let probeOnly = 0
  let total = 0
  let retrieval = 0
  let probe = 0
  let late = 0
  let early = 0
  for (const x of c) {
    if (x.bbCalls.length === 0) noBb++
    const r = x.bbCalls.filter((b) => RETRIEVAL_TOOLS.has(b.tool))
    const p = x.bbCalls.filter((b) => PROBE_TOOLS.has(b.tool))
    if (r.length > 0) withRetrieval++
    else if (p.length > 0) probeOnly++
    for (const b of x.bbCalls) {
      byTool[b.tool] = (byTool[b.tool] ?? 0) + 1
      total++
      if (RETRIEVAL_TOOLS.has(b.tool)) {
        retrieval++
        // "Late" = the agent had already read 3+ distinct files before asking bb.
        const before = filesReadBefore(x.calls, b.order)
        if (before.size >= 3) late++
        else early++
      } else if (PROBE_TOOLS.has(b.tool)) probe++
    }
  }
  const retrievalShare = total === 0 ? 0 : retrieval / total
  const verdict =
    total === 0
      ? "M1 CONFIRMED: arm C never called bb at all — the treatment was never delivered."
      : retrievalShare < 0.5
        ? `M1 PARTIALLY CONFIRMED: only ${(retrievalShare * 100).toFixed(0)}% of bb calls were retrieval; the rest were liveness probes.`
        : `M1 REJECTED: ${(retrievalShare * 100).toFixed(0)}% of bb calls were retrieval calls.`
  return {
    cells: c.length,
    cellsWithNoBb: noBb,
    cellsWithRetrieval: withRetrieval,
    cellsWithProbeOnly: probeOnly,
    totalBbCalls: total,
    retrievalCalls: retrieval,
    probeCalls: probe,
    lateCalls: late,
    earlyCalls: early,
    byTool,
    verdict,
  }
}

// ── M3: no new information ──────────────────────────────────────────────────────────────────

export interface M3Result {
  cellsAnalysed: number
  /** For each cell: share of bb-returned files the agent had ALREADY read before asking. */
  overlapShares: number[]
  meanOverlap: number
  verdict: string
}

export function m3(cells: CellFacts[]): M3Result {
  const shares: number[] = []
  for (const x of cells.filter((c) => c.arm === "C")) {
    for (const b of x.bbCalls) {
      if (!RETRIEVAL_TOOLS.has(b.tool)) continue
      const returned = filesInPayload(b.result.slice(0, 100_000))
      if (returned.size === 0) continue
      const known = filesReadBefore(x.calls, b.order)
      let hit = 0
      for (const f of returned) {
        if ([...known].some((k) => k.endsWith(f) || f.endsWith(k))) hit++
      }
      shares.push(hit / returned.size)
    }
  }
  const mean = shares.length === 0 ? 0 : shares.reduce((a, b) => a + b, 0) / shares.length
  const verdict =
    shares.length === 0
      ? "M3 UNDETERMINED: no retrieval call returned parseable file paths."
      : mean >= 0.8
        ? `M3 CONFIRMED: ${(mean * 100).toFixed(0)}% of what bb returned was already in the agent's hands — it is being used as confirmation, not as a source.`
        : `M3 REJECTED: only ${(mean * 100).toFixed(0)}% of bb's returned files were already known; bb delivered genuinely new candidates.`
  return { cellsAnalysed: shares.length, overlapShares: shares, meanOverlap: mean, verdict }
}

// ── M2: correct but ignored ─────────────────────────────────────────────────────────────────
//
// The sharpest question here: did bb hand the agent a file that belonged in the answer, and the
// agent left it out anyway? That is a DELIVERY/GUIDANCE defect, not a retrieval defect, and it is
// fixable without touching the index. Ground truth is the task's own answer key, so "correct" is
// not a judgement call.

export interface M2Result {
  cellsWithRetrieval: number
  cellsWhereBbWasRight: number
  cellsWhereAgentMissedAKnownFile: number
  missedFilesTotal: number
  verdict: string
}

function answerKeyFor(taskId: string): Set<string> | null {
  const f = path.join(REPO_ROOT, "benchmarks/typescript/project4/tasks", `${taskId}.json`)
  if (!existsSync(f)) return null
  try {
    const t = JSON.parse(readFileSync(f, "utf8")) as { expected_files?: string[] }
    return new Set(t.expected_files ?? [])
  } catch {
    return null
  }
}

export function m2(cells: CellFacts[]): M2Result {
  let withRetrieval = 0
  let bbRight = 0
  let missed = 0
  let missedTotal = 0
  for (const x of cells.filter((c) => c.arm === "C")) {
    const key = answerKeyFor(x.task)
    const retrieval = x.bbCalls.filter((b) => RETRIEVAL_TOOLS.has(b.tool))
    if (retrieval.length === 0 || !key) continue
    withRetrieval++
    const bbFiles = new Set<string>()
    for (const b of retrieval) for (const f of filesInPayload(b.result.slice(0, 200_000))) bbFiles.add(f)
    const correct = [...bbFiles].filter((f) => [...key].some((k) => k.endsWith(f) || f.endsWith(k)))
    if (correct.length > 0) bbRight++
    const sub = new Set(x.submittedFiles)
    const omitted = correct.filter((c) => ![...sub].some((s) => s.endsWith(c) || c.endsWith(s)))
    if (omitted.length > 0) {
      missed++
      missedTotal += omitted.length
    }
  }
  const verdict =
    withRetrieval === 0
      ? "M2 UNDETERMINED: no cell both retrieved and had an answer key to compare."
      : missed === 0
        ? `M2 REJECTED: in all ${withRetrieval} cell(s) with retrieval, the agent used every correct file bb handed it.`
        : `M2 CONFIRMED: in ${missed} of ${withRetrieval} cell(s), bb supplied a correct file the agent then omitted (${missedTotal} omission(s)).`
  return { cellsWithRetrieval: withRetrieval, cellsWhereBbWasRight: bbRight, cellsWhereAgentMissedAKnownFile: missed, missedFilesTotal: missedTotal, verdict }
}

// ── M4: the task does not reward retrieval ──────────────────────────────────────────────────

export interface M4Result {
  pairedCells: number
  f1WhenBbRight: number | null
  f1WhenBbWrong: number | null
  verdict: string
}

export function m4(cells: CellFacts[]): M4Result {
  const right: number[] = []
  const wrong: number[] = []
  for (const x of cells.filter((c) => c.arm === "C" && c.f1 !== null)) {
    const key = answerKeyFor(x.task)
    const retrieval = x.bbCalls.filter((b) => RETRIEVAL_TOOLS.has(b.tool))
    if (!key || retrieval.length === 0) continue
    const bbFiles = new Set<string>()
    for (const b of retrieval) for (const f of filesInPayload(b.result.slice(0, 200_000))) bbFiles.add(f)
    const anyCorrect = [...bbFiles].some((f) => [...key].some((k) => k.endsWith(f) || f.endsWith(k)))
    ;(anyCorrect ? right : wrong).push(x.f1 as number)
  }
  const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  const mr = mean(right)
  const mw = mean(wrong)
  // ── THE FIRST VERSION OF THIS VERDICT CONTRADICTED ITS OWN NUMBERS ─────────────────────────
  //
  // MEASURED BUG IN THIS ANALYSIS. The published verdict read "f1 barely differs whether bb was
  // right (0.515) or wrong (0.759)" -- a difference of 0.244 described as "barely differs". The
  // branch tested `mr - mw < 0.05`, which is true for any LARGE NEGATIVE difference, so the case
  // where bb was right AND the score was WORSE fell into the "no difference" branch.
  //
  // The sign matters and has to be read on |difference|, with the direction stated:
  //   bb right and f1 higher  -> retrieval quality predicts success (M4 rejected)
  //   bb right and f1 lower   -> being right does not help, or anti-predicts (M4 supported)
  //   |difference| < 0.05     -> no relationship (M4 supported)
  const diff = mr === null || mw === null ? null : mr - mw

  // ── THIS COMPARISON IS CONFOUNDED, AND THE FIRST VERDICT TEXT MISSED IT ────────────────────
  //
  // MEASURED. The aggregate says f1 is LOWER when bb was right (0.515) than wrong (0.759), which
  // reads as "being right hurts". Stratifying by task shows why that is nonsense: the "bb right"
  // cells are almost entirely DIFFERENT TASKS from the "bb wrong" cells.
  //
  //   task          bb_right            bb_wrong
  //   cb8aaf6       —                   n=3  f1=1.000
  //   523cf9b       —                   n=3  f1=0.800
  //   2ef9186       —                   n=1  f1=0.947
  //   5f80cde       n=1  f1=0.560       —
  //   6925cc3       n=1  f1=0.471       —
  //
  // So the comparison is really "hard tasks where bb's answer is relevant" against "easy tasks
  // where it is not". f1 is a property of the TASK here, not of bb's correctness. With n=1 on
  // either side and no task appearing on both sides, this comparison has no power at all and its
  // sign must not be reported as a finding.
  //
  // The check below makes that explicit: M4 is reported UNDETERMINED unless at least one task
  // contributes to BOTH sides, because only then is the comparison within-task.
  const sharedTasks = new Set<string>()
  {
    const seen = new Map<string, { right: boolean; wrong: boolean }>()
    for (const x of cells.filter((c) => c.arm === "C" && c.f1 !== null)) {
      const key = answerKeyFor(x.task)
      if (!key) continue
      const ret = x.bbCalls.filter((b) => RETRIEVAL_TOOLS.has(b.tool))
      if (ret.length === 0) continue
      const bb = new Set<string>()
      for (const b of ret) for (const f of filesInPayload(b.result.slice(0, 200_000))) bb.add(f)
      const anyCorrect = [...bb].some((f) => [...key].some((k) => k.endsWith(f) || f.endsWith(k)))
      const e = seen.get(x.task) ?? { right: false, wrong: false }
      if (anyCorrect) e.right = true
      else e.wrong = true
      seen.set(x.task, e)
    }
    for (const [t, e] of seen) if (e.right && e.wrong) sharedTasks.add(t)
  }

  const verdict =
    mr === null || mw === null || diff === null
      ? "M4 UNDETERMINED: no contrast available (one side of the comparison is empty)."
      : sharedTasks.size === 0
        ? `M4 UNDETERMINED (CONFOUNDED): the apparent gap (right ${mr.toFixed(3)} vs wrong ${mw.toFixed(3)}) compares DIFFERENT TASKS. No task contributes to both sides, so this is a contrast between hard tasks where bb's answer is relevant and easy tasks where it is not — f1 is a property of the task, not of bb's correctness. Reporting the sign would be a category error; n must be raised per task before M4 can be decided.`
        : Math.abs(diff) < 0.05
          ? `M4 CONFIRMED: within the ${sharedTasks.size} task(s) that appear on both sides, f1 barely differs whether bb was right (${mr.toFixed(3)}) or wrong (${mw.toFixed(3)}).`
          : diff < 0
            ? `M4 CONFIRMED, AND BACKWARDS: within the ${sharedTasks.size} task(s) on both sides, f1 is LOWER when bb was right (${mr.toFixed(3)}) than wrong (${mw.toFixed(3)}).`
            : `M4 REJECTED: within the ${sharedTasks.size} task(s) on both sides, f1 is higher when bb was right (${mr.toFixed(3)}) than wrong (${mw.toFixed(3)}), by ${diff.toFixed(3)}.`
  return { pairedCells: right.length + wrong.length, f1WhenBbRight: mr, f1WhenBbWrong: mw, verdict }
}

// ── M5: cost ────────────────────────────────────────────────────────────────────────────────

export interface M5Result {
  pairs: number
  meanCallsA: number
  meanCallsC: number
  verdict: string
}

export function m5(cells: CellFacts[]): M5Result {
  const byTask = new Map<string, { A?: CellFacts; C?: CellFacts }>()
  for (const x of cells) {
    if (x.arm !== "A" && x.arm !== "C") continue
    const e = byTask.get(x.task) ?? {}
    if (x.arm === "A" && !e.A) e.A = x
    if (x.arm === "C" && !e.C) e.C = x
    byTask.set(x.task, e)
  }
  const pairs = [...byTask.values()].filter((e) => e.A && e.C)
  const A = pairs.map((e) => e.A as CellFacts)
  const C = pairs.map((e) => e.C as CellFacts)
  const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
  const sA = mean(A.map((x) => x.calls.length))
  const sC = mean(C.map((x) => x.calls.length))
  const verdict =
    A.length === 0
      ? "M5 UNDETERMINED: no complete pairs."
      : sC > sA * 1.15
        ? `M5 CONFIRMED: arm C used ${((sC / Math.max(1, sA) - 1) * 100).toFixed(0)}% more tool calls than arm A for the same task.`
        : "M5 REJECTED: arm C did not spend meaningfully more tool calls than arm A."
  return { pairs: A.length, meanCallsA: sA, meanCallsC: sC, verdict }
}

// ── M6: was there ANY case grep could not reach? ────────────────────────────────────────────
//
// The decisive question for "is the product useless here". If bb's answer is always obtainable by
// grepping, a structure-aware index adds nothing on this corpus and the finding is about the TASK
// SHAPE, not the product.
//
// Stated as a PROXY: count cells where the agent's own read/grep calls never surfaced a correct
// file (so direct reading failed) but a bb retrieval DID surface one. If that count is zero across
// every cell, bb never did anything the agent could not already do on this corpus.

export interface M6Result {
  cellsExamined: number
  cellsWhereGrepNeverFoundACorrectFile: number
  cellsWhereBbFoundWhatGrepMissed: number
  verdict: string
}

export function m6(cells: CellFacts[]): M6Result {
  let examined = 0
  let grepFailed = 0
  let bbRescued = 0
  for (const x of cells.filter((c) => c.arm === "C")) {
    const key = answerKeyFor(x.task)
    if (!key) continue
    examined++
    const hostFiles = new Set<string>()
    for (const c of x.calls) {
      if (!/^(read|grep|glob|bash)$/.test(c.tool)) continue
      for (const f of filesInPayload(c.input)) hostFiles.add(f)
      for (const f of filesInPayload(c.result.slice(0, 40_000))) hostFiles.add(f)
    }
    const hostHit = [...hostFiles].some((f) => [...key].some((k) => k.endsWith(f) || f.endsWith(k)))
    if (hostHit) continue
    grepFailed++
    const bbFiles = new Set<string>()
    for (const b of x.bbCalls) for (const f of filesInPayload(b.result.slice(0, 200_000))) bbFiles.add(f)
    const bbHit = [...bbFiles].some((f) => [...key].some((k) => k.endsWith(f) || f.endsWith(k)))
    if (bbHit) bbRescued++
  }
  const verdict =
    examined === 0
      ? "M6 UNDETERMINED: no arm-C cell had an answer key."
      : bbRescued === 0
        ? `M6 SUPPORTED: in ${examined} cell(s), there was never a case where the agent's own reading missed a correct file and bb found it. On this corpus bb did nothing the agent could not already do.`
        : `M6 REJECTED: in ${bbRescued} of ${grepFailed} cell(s) where direct reading missed a correct file, bb found one -- the product uniquely enabled the answer.`
  return { cellsExamined: examined, cellsWhereGrepNeverFoundACorrectFile: grepFailed, cellsWhereBbFoundWhatGrepMissed: bbRescued, verdict }
}

// ── entry ───────────────────────────────────────────────────────────────────────────────────

function main(): void {
  const argv = process.argv.slice(2)
  const get = (n: string, d: string): string => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? (argv[i + 1] ?? d) : d
  }
  const workDir = path.resolve(REPO_ROOT, get("workdir", "benchmarks/.work"))
  const json = argv.includes("--json")

  const cells = collectCells(workDir)
  const r1 = m1(cells)
  const r2 = m2(cells)
  const r3 = m3(cells)
  const r4 = m4(cells)
  const r5 = m5(cells)
  const r6 = m6(cells)
  const result = { cells: cells.length, m1: r1, m2: r2, m3: r3, m4: r4, m5: r5, m6: r6 }

  if (json) {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  console.log(`why: ${cells.length} valid cell(s) over ${new Set(cells.map((c) => c.wave)).size} wave(s)\n`)
  console.log("M1 — DELIVERY FAILURE")
  console.log(`  arm-C cells: ${r1.cells}  (no bb at all: ${r1.cellsWithNoBb}, retrieval: ${r1.cellsWithRetrieval}, probe-only: ${r1.cellsWithProbeOnly})`)
  console.log(`  bb calls: ${r1.totalBbCalls} total = ${r1.retrievalCalls} retrieval + ${r1.probeCalls} probe`)
  console.log(`  retrieval timing: ${r1.earlyCalls} early (before reading) / ${r1.lateCalls} late (after 3+ files read)`)
  console.log(`  by tool: ${JSON.stringify(r1.byTool)}`)
  console.log(`  ${r1.verdict}\n`)
  console.log("M2 — CORRECT BUT IGNORED")
  console.log(`  cells with retrieval + answer key: ${r2.cellsWithRetrieval}`)
  console.log(`  bb supplied a correct file the agent omitted: ${r2.cellsWhereAgentMissedAKnownFile} cell(s), ${r2.missedFilesTotal} omission(s)`)
  console.log(`  ${r2.verdict}\n`)
  console.log("M3 — NO NEW INFORMATION")
  console.log(`  retrieval calls analysed: ${r3.cellsAnalysed}`)
  console.log(`  mean share of bb's answer already known: ${(r3.meanOverlap * 100).toFixed(0)}%`)
  console.log(`  ${r3.verdict}\n`)
  console.log("M4 — THE TASK DOES NOT REWARD IT")
  console.log(`  paired arm-C cells: ${r4.pairedCells}`)
  console.log(`  f1 when bb was right: ${r4.f1WhenBbRight === null ? "—" : r4.f1WhenBbRight.toFixed(3)}`)
  console.log(`  f1 when bb was wrong: ${r4.f1WhenBbWrong === null ? "—" : r4.f1WhenBbWrong.toFixed(3)}`)
  console.log(`  ${r4.verdict}\n`)
  console.log("M5 — COST")
  console.log(`  pairs: ${r5.pairs}  mean tool calls: A=${r5.meanCallsA.toFixed(1)} C=${r5.meanCallsC.toFixed(1)}`)
  console.log(`  ${r5.verdict}\n`)
  console.log("M6 — WAS THERE ANY CASE GREP COULD NOT REACH?")
  console.log(`  cells examined: ${r6.cellsExamined}`)
  console.log(`  cells where direct reading never found a correct file: ${r6.cellsWhereGrepNeverFoundACorrectFile}`)
  console.log(`  cells where bb found one anyway: ${r6.cellsWhereBbFoundWhatGrepMissed}`)
  console.log(`  ${r6.verdict}`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
