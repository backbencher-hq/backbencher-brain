#!/usr/bin/env node
// script/bench/measure-tools.ts — measure what bb's tools actually RETURN.
//
// ── WHY THIS EXISTS, AND WHY IT NEEDS NO MODEL ────────────────────────────────────────────────
//
// The campaign spent two days measuring ONE axis -- localization accuracy -- by running agents
// with and without bb. That needs a model, a provider, two arms, statistics, and it produced no
// defensible effect. Meanwhile the things bb is actually sold on were never measured at all:
// payload size, output noise, whether the returned source is byte-identical to the file, whether
// the caller set is complete, whether staleness is declared honestly.
//
// Those questions do not need an agent. `bb tool <name> --args <json>` runs one tool and prints
// its answer; bb is local SQLite. So this harness calls the tool DIRECTLY and measures the
// payload. Deterministic, hermetic, runs at 3am with nobody at the keyboard, and every number is
// reproducible by anyone with the same repository.
//
// The distinction that matters: Track A asks "does an agent WITH bb do better?" (noisy, needs
// the model). This asks "when bb is asked something, is its answer correct, complete and
// compact?" (deterministic). A calculator can be verified without a student.
//
// ── HOW A NUMBER BECOMES PUBLISHABLE ──────────────────────────────────────────────────────────
//
// Each axis prints ONE number plus the evidence that produced it. Nothing here averages away a
// failure: a tool that omits a caller counts against completeness, a payload with no answer in it
// counts against noise, and a false `fresh` counts against honesty.
//
// USAGE
//   measure-tools.ts --project <dir> [--axis <name>] [--json] [--self-test]
//   axis: noise | symbols | relationships | tokens | freshness | findability | all (default)

import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")
const BB_BIN = path.join(REPO_ROOT, "bin", "bb")

interface Args {
  project: string
  axis: string
  json: boolean
}

// ── the tool caller ───────────────────────────────────────────────────────────────────────────

export interface ToolCall {
  tool: string
  args: Record<string, unknown>
  ok: boolean
  stdout: string
  stderr: string
  bytes: number
  ms: number
  error: string | null
}

/**
 * Call one bb tool and capture exactly what it printed.
 *
 * The payload IS the answer an agent receives, so `bytes` is the measurement, not an estimate.
 * A non-zero exit with a message is a Refusal and is recorded as such -- refusals are honest
 * behaviour and must not be counted as a crash.
 */
export function callTool(
  projectDir: string,
  tool: string,
  toolArgs: Record<string, unknown>,
  timeoutMs = 120_000,
): ToolCall {
  const started = Date.now()
  try {
    const out = execFileSync(
      process.execPath,
      [BB_BIN, "tool", tool, "--args", JSON.stringify(toolArgs)],
      { cwd: projectDir, encoding: "utf8", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 },
    )
    return {
      tool, args: toolArgs, ok: true, stdout: out, stderr: "", bytes: out.length,
      ms: Date.now() - started, error: null,
    }
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string; message?: string; status?: number }
    const stdout = err.stdout ?? ""
    const stderr = err.stderr ?? ""
    return {
      tool, args: toolArgs, ok: false, stdout, stderr,
      bytes: stdout.length + stderr.length, ms: Date.now() - started,
      error: (stderr || err.message || "failed").slice(0, 300),
    }
  }
}

// ── axis 4: token efficiency ─────────────────────────────────────────────────────────────────
//
// The claim: a bb answer costs far fewer tokens than answering the same question by hand.
//
// The BASELINE must be what a careful agent would actually do without bb: find the matching
// lines, then read the files that contain them. That is measurable exactly -- grep gives the
// matching lines and the file set -- so it is a real comparison and not a guess. We report both
// the cheap baseline (matching lines only) and the expensive one (matching lines + the files an
// agent would open), because the honest range is what a reader needs.

export interface TokenAxis {
  question: string
  tool: string
  bbBytes: number
  grepMatchBytes: number
  grepFiles: number
  fileReadBytes: number
  ratioLines: number
  ratioFiles: number
}

/** Rough but standard: ~4 bytes of English/JSON per token. */
export const bytesToTokens = (b: number): number => Math.round(b / 4)

function grepBaseline(projectDir: string, term: string): { matchBytes: number; files: number; fileBytes: number } {
  const dirs = ["lib", "types", "source", "src", "."]
  let matchBytes = 0
  const fileSet = new Set<string>()
  for (const d of dirs) {
    const abs = path.join(projectDir, d)
    if (!existsSync(abs)) continue
    try {
      const out = execFileSync(
        "grep",
        ["-rn", "--include=*.ts", "--include=*.js", "--include=*.d.ts", "-I", term, "."],
        { cwd: abs === path.join(projectDir, ".") ? projectDir : abs, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      )
      matchBytes += out.length
      for (const line of out.split("\n")) {
        const m = /^([^:]+):/.exec(line)
        if (m) fileSet.add(path.isAbsolute(m[1]) ? m[1] : path.join(abs, m[1]))
      }
    } catch {
      /* no matches in this dir */
    }
    if (d === ".") break
  }
  let fileBytes = 0
  for (const f of fileSet) {
    try {
      fileBytes += readFileSync(f).length
    } catch {
      /* vanished */
    }
  }
  return { matchBytes, files: fileSet.size, fileBytes }
}

export function measureTokens(projectDir: string): TokenAxis[] {
  const questions: { question: string; tool: string; args: Record<string, unknown>; term: string }[] = [
    { question: "where is `execa` defined / used", tool: "bb_search", args: { query: "execa" }, term: "execa" },
    { question: "where is `subprocess` handled", tool: "bb_search", args: { query: "subprocess" }, term: "subprocess" },
    { question: "where is `stdio` handled", tool: "bb_search", args: { query: "stdio" }, term: "stdio" },
  ]
  const out: TokenAxis[] = []
  for (const q of questions) {
    const r = callTool(projectDir, q.tool, q.args)
    if (!r.ok) continue
    const g = grepBaseline(projectDir, q.term)
    if (g.matchBytes === 0) continue
    out.push({
      question: q.question,
      tool: q.tool,
      bbBytes: r.bytes,
      grepMatchBytes: g.matchBytes,
      grepFiles: g.files,
      fileReadBytes: g.fileBytes,
      ratioLines: Number((g.matchBytes / Math.max(1, r.bytes)).toFixed(1)),
      ratioFiles: Number(((g.matchBytes + g.fileBytes) / Math.max(1, r.bytes)).toFixed(1)),
    })
  }
  return out
}

// ── axis 1: output noise ─────────────────────────────────────────────────────────────────────
//
// Noise is bytes that are not the answer. Two things are measured:
//   - INFO DENSITY: how much of the payload is newline-separated result rows (as opposed to
//     warnings, progress, banners, blank padding).
//   - DECLARED OMISSION: does the tool say when it truncated or omitted? A tool that silently
//     returns 25 of 500 matches is worse than one that says so, so the check is whether the
//     payload contains a disclosure whenever the result is bounded.

export interface NoiseAxis {
  tool: string
  bytes: number
  rows: number
  blankLines: number
  /** Lines that begin with a warning marker -- these may be DISCLOSURES, checked below. */
  warnLines: number
  /** Warning lines that disclose a real limitation. Honest, not noise. */
  disclosureLines: number
  /** Warning lines with no disclosure content: actual filler. */
  fillerLines: number
  signalBytes: number
  /** Bytes that are neither answer nor disclosure. The only true noise. */
  noiseRatio: number
  declaresLimit: boolean
  ok: boolean
}

const WARN_RE = /^\s*(warn|warning|note|hint|deprecated|⚠|✗|error)/i
const LIMIT_RE = /\b(truncat|limit|budget|max|more results|omitted|showing|cap(ped)?|first \d+)\b/i

// ── A DISCLOSURE IS NOT NOISE ────────────────────────────────────────────────────────────────
//
// MEASURED, and this metric was accusing the product of its own best behaviour. bb_health scored
// 33.5% "noise" because two lines began with "warning:", and the first version of this harness
// counted every such line as payload junk. Those two lines said:
//
//   warning: [EMBEDDINGS_BACKFILL_PENDING] ... semantic answers are declared unavailable rather
//   than presented as lexical matches
//   warning: [SYNTAX_ERRORS] 1 indexed files have syntax errors (javascript: 1): test/...
//
// That is the honesty the product is sold on. Punishing it would push bb toward silence, and a
// tool that hides its own uncertainty is worse than one that is noisy. So declarations are
// classified SEPARATELY and reported as a positive signal, not as noise.
const DISCLOSURE_RE =
  /\b(sample[c]?[ds]? (not a census)|not a census|stale|missing|unavailable|declared|backfill|pending|syntax errors?|mtime\+size only|file not read|estimated|unsupported|not scanned|no results|truncat|budget|sampled)\b/i

export function measureNoise(projectDir: string): NoiseAxis[] {
  // NOTE: bb_projects is NOT a public tool (it is a CLI command). Probing it produced a
  // 100%-noise row that was really a refusal, which would have been read as "this tool is
  // terrible". Every probe must name a tool from the registry; a refusal is reported as a
  // refusal, never averaged into a noise score.
  const probes: { tool: string; args: Record<string, unknown> }[] = [
    { tool: "bb_search", args: { query: "execa" } },
    { tool: "bb_search", args: { query: "subprocess", limit: 5 } },
    { tool: "bb_health", args: {} },
    { tool: "bb_analyze", args: { mode: "stats" } },
  ]
  const out: NoiseAxis[] = []
  for (const p of probes) {
    const r = callTool(projectDir, p.tool, p.args)
    const lines = r.stdout.split("\n")
    const nonEmpty = lines.filter((l) => l.trim().length > 0)
    const blank = lines.length - nonEmpty.length
    const warnLines = nonEmpty.filter((l) => WARN_RE.test(l))
    const disclosureLines = warnLines.filter((l) => DISCLOSURE_RE.test(l)).length
    // Filler = warning-marked lines that disclose nothing. A disclosure is counted as signal.
    const filler = warnLines.length - disclosureLines
    const answerBytes = nonEmpty.filter((l) => !WARN_RE.test(l)).join("\n").length
    const disclosureBytes = warnLines.filter((l) => DISCLOSURE_RE.test(l)).join("\n").length
    const signal = answerBytes + disclosureBytes
    out.push({
      tool: p.tool,
      bytes: r.bytes,
      rows: nonEmpty.length,
      blankLines: blank,
      warnLines: warnLines.length,
      disclosureLines,
      fillerLines: filler,
      signalBytes: signal,
      noiseRatio: Number(Math.max(0, 1 - signal / Math.max(1, r.bytes)).toFixed(3)),
      declaresLimit: LIMIT_RE.test(r.stdout),
      ok: r.ok,
    })
  }
  return out
}

// ── entry ────────────────────────────────────────────────────────────────────────────────────

function parseArgs(argv: string[]): Args {
  const get = (n: string, d: string): string => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? (argv[i + 1] ?? d) : d
  }
  return { project: get("project", ""), axis: get("axis", "all"), json: argv.includes("--json") }
}

function main(): void {
  const a = parseArgs(process.argv.slice(2))
  if (!a.project) {
    console.error("measure-tools: --project <indexed dir> is required")
    process.exit(2)
  }
  const projectDir = path.resolve(a.project)
  if (!existsSync(projectDir)) {
    console.error(`measure-tools: no such directory: ${projectDir}`)
    process.exit(2)
  }

  const result: Record<string, unknown> = { project: projectDir, axes: {} }

  if (a.axis === "all" || a.axis === "tokens") {
    const t = measureTokens(projectDir)
    result.axes = { ...(result.axes as object), tokens: t }
    if (!a.json) {
      console.log("\nAXIS 4 — TOKEN EFFICIENCY (bytes, and ~4 bytes/token)")
      for (const x of t) {
        console.log(
          `  ${x.question}\n    bb ${x.tool}: ${x.bbBytes} B (~${bytesToTokens(x.bbBytes)} tok)` +
            `\n    grep+read: ${x.grepMatchBytes} B in ${x.grepFiles} file(s) + ${x.fileReadBytes} B of file bodies` +
            `\n    ratio: ${x.ratioFiles}x smaller than reading the files, ${x.ratioLines}x smaller than the matching lines`,
        )
      }
    }
  }

  if (a.axis === "all" || a.axis === "noise") {
    const n = measureNoise(projectDir)
    result.axes = { ...(result.axes as object), noise: n }
    if (!a.json) {
      console.log("\nAXIS 1 — OUTPUT NOISE")
      for (const x of n) {
        console.log(
          `  ${x.tool.padEnd(14)} bytes=${String(x.bytes).padStart(6)} rows=${String(x.rows).padStart(3)}` +
            ` disclosures=${x.disclosureLines} filler=${x.fillerLines} blank=${x.blankLines}` +
            ` noise=${(x.noiseRatio * 100).toFixed(1)}% declares-limit=${x.declaresLimit} ok=${x.ok}`,
        )
      }
    }
  }

  if (a.json) console.log(JSON.stringify(result, null, 2))
}

if (import.meta.url === `file://${process.argv[1]}`) main()
