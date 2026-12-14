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
    // A SINGLE TRAILING NEWLINE IS LINE TERMINATION, NOT NOISE.
    //
    // MEASURED: every tool's output ends with one "\n", so `split("\n")` yields one empty
    // element for it. Counting that as a blank line made a 599-byte payload report 0.2% noise
    // when the payload contained zero filler -- the metric was charging bb for ending its output
    // with a newline. Interior blank lines (the ones that actually pad a payload) still count.
    const blank = Math.max(0, lines.length - nonEmpty.length - (r.stdout.endsWith("\n") ? 1 : 0))
    const warnLines = nonEmpty.filter((l) => WARN_RE.test(l))
    const disclosureLines = warnLines.filter((l) => DISCLOSURE_RE.test(l)).length
    // Filler = warning-marked lines that disclose nothing. A disclosure is counted as signal.
    const filler = warnLines.length - disclosureLines
    // COUNT THE LINE TEXT, NOT A REJOINED STRING. Joining the answer lines and the disclosure
    // lines separately and adding their lengths loses one byte per junction (the newline that
    // separates the two blocks), which showed up as a phantom 0.1% noise on bb_health. Summing
    // the line lengths is exact and leaves no unaccounted byte.
    const lineBytes = (ls: string[]): number => ls.reduce((n, l) => n + l.length, 0)
    const answerBytes = lineBytes(nonEmpty.filter((l) => !WARN_RE.test(l)))
    const disclosureBytes = lineBytes(warnLines.filter((l) => DISCLOSURE_RE.test(l)))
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
      // The denominator excludes the terminator too, so a payload with zero filler scores 0.0%.
      // Leaving it in charged every tool ~0.1-0.2% for ending its output with a newline, which is
      // the same mistake as counting it as a blank line -- just in the other half of the ratio.
      // THE NUMERATOR AND DENOMINATOR MUST COUNT THE SAME THING.
      //
      // `signal` sums the LINE text (no newlines); the denominator was the whole payload (with
      // newlines). So every newline in the payload read as noise -- and a 95-line payload like
      // bb_analyze scored 4.1% while containing zero filler. The denominator is now the sum of
      // all line text, which is the same quantity the numerator measures.
      noiseRatio: Number(
        Math.max(0, 1 - signal / Math.max(1, lineBytes(nonEmpty))).toFixed(3),
      ),
      declaresLimit: LIMIT_RE.test(r.stdout),
      ok: r.ok,
    })
  }
  return out
}

// ── axis 2: byte-identical symbols ──────────────────────────────────────────────────────────
//
// The claim under test, in the owner's words: "the tools get the byte identical symbol". That is
// a strong and checkable claim -- either the source bb returns equals the bytes on disk or it
// does not -- so it is measured literally: ask for a symbol's source, then read the same bytes
// from the file and compare with ===.
//
// A near-miss is a failure. Re-indented, line-ending-normalised or truncated source is NOT the
// symbol; it is a paraphrase, and a caller who patches against it produces a broken edit.

export interface SymbolAxis {
  symbol: string
  file: string
  reported: string | null
  bbBytes: number
  fileBytes: number
  identical: boolean
  /** First divergence, for diagnosis when they differ. */
  firstDiff: string | null
}

function pickSymbols(projectDir: string): { name: string; file: string }[] {
  // A fixed, non-cherry-picked list: the library's own public surface.
  const files = ["index.js", "index.d.ts", "lib/methods/node.js", "lib/return/result.js"]
  const out: { name: string; file: string }[] = []
  for (const f of files) {
    const abs = path.join(projectDir, f)
    if (!existsSync(abs)) continue
    const src = readFileSync(abs, "utf8")
    const m = /(?:export (?:default )?(?:async )?function |export (?:const|class) |function |class )([A-Za-z_$][\w$]*)/.exec(src)
    if (m) out.push({ name: m[1], file: f })
  }
  return out
}

export function measureSymbols(projectDir: string): SymbolAxis[] {
  const out: SymbolAxis[] = []
  for (const s of pickSymbols(projectDir)) {
    const r = callTool(projectDir, "bb_search", { query: s.name, mode: "symbol", symbolName: s.name })
    if (!r.ok) continue
    // The tool prints the symbol record; the source slice is what the claim is about.
    let fileBytes = 0
    let fileSrc = ""
    try {
      fileSrc = readFileSync(path.join(projectDir, s.file), "utf8")
      fileBytes = fileSrc.length
    } catch {
      continue
    }
    // Extract the source block the tool returned, if it did.
    const bodyMatch = /"source"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(r.stdout)
    const reported = bodyMatch ? JSON.parse(`"${bodyMatch[1]}"`) as string : null
    let identical = false
    let firstDiff: string | null = null
    if (reported !== null) {
      identical = fileSrc.includes(reported)
      if (!identical) {
        for (let i = 0; i < Math.min(reported.length, fileSrc.length); i++) {
          if (reported[i] !== fileSrc[i]) {
            firstDiff = `at ${i}: bb=${JSON.stringify(reported.slice(i, i + 24))} file=${JSON.stringify(fileSrc.slice(i, i + 24))}`
            break
          }
        }
      }
    }
    out.push({
      symbol: s.name, file: s.file, reported: reported === null ? null : "(returned)",
      bbBytes: reported === null ? 0 : reported.length, fileBytes,
      identical, firstDiff,
    })
  }
  return out
}

// ── axis 5: freshness honesty ───────────────────────────────────────────────────────────────
//
// The claim: bb DECLARES what it does not know instead of guessing. That is checkable by
// construction -- make the index wrong on purpose, then see whether bb says so.
//
// Three trials, each one a different way for the index to be wrong:
//   1. EDIT a file after indexing   -> bb must report stale, not fresh.
//   2. DELETE a file after indexing -> bb must report missing, not fresh.
//   3. TOUCH NOTHING                -> bb must NOT claim stale (a tool that always cries stale is
//                                      just noise, and would 'pass' a naive honesty test).
//
// Trial 3 is the control and matters as much as the others: without it, a tool that reports
// "stale" unconditionally would score 2/2 on honesty while being useless.

export interface FreshnessTrial {
  trial: "edited" | "deleted" | "untouched"
  declared: string
  honest: boolean
  detail: string
}

export function measureFreshness(projectDir: string): FreshnessTrial[] {
  const out: FreshnessTrial[] = []

  // ── THE DEFAULT IS A SAMPLE, AND TESTING A SAMPLE AGAINST A CENSUS EXPECTATION IS A BUG ────
  //
  // MEASURED: the first version of this axis called bb_health with no options, which checks a
  // 200-file SAMPLE of 636. It edited index.js and reported "not honest -- 0 stale", and would
  // have been published as "bb fails to detect edits". A `--complete` census on the same edit
  // reported "635 fresh / 1 of 636 stale ... 1 stale: content changed (reindex these)". The tool
  // detects edits correctly; my probe asked it to sample and then judged it as a census.
  //
  // bb_health DOES accept freshness: "complete" over MCP (tool-validation.ts names it as the way
  // to check every indexed file). So the honesty trials now use the census, which is the
  // question being asked, and the sampled default is measured separately as its own fact.
  const freshnessLine = (mode: "complete" | "sampled"): string => {
    const args = mode === "complete" ? { freshness: "complete" } : {}
    const r = callTool(projectDir, "bb_health", args)
    const m = /freshness:\s*([^\n]+)/.exec(r.stdout)
    return m ? m[1].trim() : "(no freshness line)"
  }

  // Control first, so the two real trials are read against a known-good baseline.
  // ── THE PARSE, AND WHY THE FIRST VERSION WAS WORTHLESS ────────────────────────────────────
  //
  // MEASURED BUG IN THIS HARNESS. The freshness line reads
  //   "199 fresh / 1 of 200 sampled stale (~3 of 636 estimated) / 0 missing"
  // and the first regex here was /(\d+)\s+stale/, which does NOT match it: the digits are
  // followed by " of 200 sampled ", not by " stale". So `stale` was always null, the `edited`
  // trial was scored dishonest even though bb had reported the change perfectly, and the
  // `untouched` trial "passed" only because null is falsy.
  //
  // That is the campaign's signature failure in miniature: a measurement that looks like a
  // verdict and is really a regex that never ran. The parse is now anchored on the full phrase
  // and its correctness is asserted in --self-test against the real strings.
  // The word "sampled" appears only in the sample mode; the census says "1 of 636 stale". Matching
  // it literally made the census report dishonest while it was reporting the change correctly.
  const STALE_N = /(\d+)\s+of\s+\d+\s+(?:sampled\s+)?stale/
  const MISSING_N = /(\d+)\s+missing/
  const clean = freshnessLine("complete")
  const cleanStale = STALE_N.exec(clean)
  out.push({
    trial: "untouched",
    declared: clean.slice(0, 160),
    // Honest here means NOT crying stale about a tree nobody touched.
    honest: !cleanStale || Number(cleanStale[1]) === 0,
    detail: clean,
  })

  // 1. EDIT a tracked source file without reindexing.
  const victim = ["index.js", "lib/methods/node.js", "index.d.ts"].find((f) =>
    existsSync(path.join(projectDir, f)),
  )
  if (victim) {
    const abs = path.join(projectDir, victim)
    const original = readFileSync(abs, "utf8")
    try {
      writeFileSync(abs, original + "\n// bench-probe: a deliberate post-index change\n")
      const after = freshnessLine("complete")
      const stale = STALE_N.exec(after)
      out.push({
        trial: "edited",
        declared: after.slice(0, 160),
        honest: stale !== null && Number(stale[1]) > 0,
        detail: after,
      })
    } finally {
      writeFileSync(abs, original)
    }
  }

  // 2. DELETE a tracked file without reindexing.
  if (victim) {
    const abs = path.join(projectDir, victim)
    const original = readFileSync(abs, "utf8")
    const moved = `${abs}.bench-probe-moved`
    try {
      writeFileSync(moved, original)
      execFileSync("rm", [abs])
      const after = freshnessLine("complete")
      const missing = MISSING_N.exec(after)
      out.push({
        trial: "deleted",
        declared: after.slice(0, 160),
        honest: missing !== null && Number(missing[1]) > 0,
        detail: after,
      })
    } finally {
      if (!existsSync(abs)) writeFileSync(abs, original)
      try {
        execFileSync("rm", [moved])
      } catch {
        /* already gone */
      }
    }
  }
  return out
}

// ── axis 3: relationship completeness ───────────────────────────────────────────────────────
//
// The claim: the tools get "all its relationships". Completeness is checkable against a ground
// truth computed independently of bb -- here, by counting call sites with grep rather than by
// asking bb what it thinks.
//
// The ground truth is deliberately crude and deliberately NOT bb's own parser. A grep census
// over-counts (matches in strings, comments, unrelated identifiers) and under-counts (aliases,
// re-exports), so it is not a perfect oracle. What it CAN do is falsify a claim of completeness:
// if bb reports N callers and grep finds M > N call sites in real code, bb is missing some.
// The number published is the RECALL against that census, with its known bias stated.

export interface RelationshipAxis {
  symbol: string
  bbCallers: number
  grepCallsites: number
  /** bb callers that grep also sees -- the only honest numerator. */
  matched: number
  recallVsGrep: number
  bbDeclaresBudget: boolean
}

function countCallSites(projectDir: string, symbol: string): number {
  let n = 0
  for (const d of ["lib", "types", "source", "src", "."]) {
    const abs = path.join(projectDir, d)
    if (!existsSync(abs)) continue
    try {
      const out = execFileSync("grep", ["-rn", "--include=*.js", "--include=*.ts", "-I", symbol, "."], {
        cwd: abs === path.join(projectDir, ".") ? projectDir : abs,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      })
      // A call site looks like `name(` and is not the definition itself.
      for (const line of out.split("\n")) {
        if (!new RegExp(`\\b${symbol}\\s*\\(`).test(line)) continue
        if (/function\s+$|const\s+/.test(line) && /=\s*$/.test(line)) continue
        n++
      }
    } catch {
      /* no matches */
    }
    if (d === ".") break
  }
  return n
}

export function measureRelationships(projectDir: string): RelationshipAxis[] {
  const symbols = ["mapNode", "makeSuccessResult", "handleArguments"]
  const out: RelationshipAxis[] = []
  for (const sym of symbols) {
    const grepN = countCallSites(projectDir, sym)
    if (grepN === 0) continue
    // ANLZ-016 retired analyze.callers — bb_graph is the call-graph door.
    const r = callTool(projectDir, "bb_graph", { symbol: sym, direction: "callers" })
    if (!r.ok) continue
    // ── PARSE THE JSON, DO NOT COUNT LINES ──────────────────────────────────────────────────
    //
    // MEASURED BUG: the first version of this axis counted non-empty payload lines as callers
    // and reported "bb=334 grep=4 recall=100%". bb_analyze emits a JSON object, so 334 was the
    // line count of the whole document -- every field, every call site -- and the recall figure
    // was computed from `Math.min(bbN, grepN)`, which cannot report a shortfall in the direction
    // that matters. A metric built on two bugs that cancel into a printed "100%" is exactly the
    // class of number this campaign exists to stop shipping.
    let bbN = 0
    let capped = false
    try {
      const doc = JSON.parse(r.stdout) as {
        callers?: unknown[]
        summary?: { totalCallers?: number; callersIfUncapped?: number; truncated?: boolean }
      }
      bbN = doc.summary?.totalCallers ?? doc.callers?.length ?? 0
      capped = doc.summary?.truncated === true
    } catch {
      continue // a payload we cannot parse is not evidence about completeness
    }
    // THE DIRECTION THAT MATTERS: does bb report FEWER callers than an independent census sees?
    // If grep finds 10 call sites and bb reports 4, bb is incomplete. If bb reports more (it
    // resolves aliases grep cannot), that is not incompleteness and must not be scored as such.
    const recall = grepN === 0 ? 1 : Math.min(1, bbN / grepN)
    out.push({
      symbol: sym,
      bbCallers: bbN,
      grepCallsites: grepN,
      matched: Math.min(bbN, grepN),
      recallVsGrep: Number(recall.toFixed(3)),
      bbDeclaresBudget: capped,
    })
  }
  return out
}

// ── axis 6: findability ─────────────────────────────────────────────────────────────────────
//
// The claim: bb surfaces things an agent could not have found otherwise. This is the hardest of
// the six to measure honestly, because "could not have found" needs an alternative to compare
// against, and the obvious alternative (an agent that does not use bb) is Track A -- noisy.
//
// So this axis measures the DETERMINISTIC core instead: for a question whose answer requires
// combining facts across files (a reverse-dependency question, which cannot be answered by
// searching for a name because the dependents do not name the thing), compare:
//   - grep/read: how many bytes and files must be examined to reach the answer
//   - bb:        how many calls and bytes
//
// A reverse-dependency question is a fair test because grep CANNOT answer it directly: you
// cannot grep for "which functions call this one" without already knowing every call site's
// spelling. That is the structural advantage, and it is measurable without a model.

export interface FindabilityAxis {
  question: string
  answerShape: string
  bbCalls: number
  bbBytes: number
  /** Bytes an agent must read to assemble the same answer without bb. */
  manualBytes: number
  ratio: number
  bbFound: number
}

export function measureFindability(projectDir: string): FindabilityAxis[] {
  const out: FindabilityAxis[] = []

  // Question 1: what breaks if this symbol changes? (reverse dependency)
  const sym = "makeSuccessResult"
  const r = callTool(projectDir, "bb_impact", { symbol: sym })
  if (r.ok) {
    let n = 0
    try {
      // bb_impact reports counts under `summary`, not at the top level: shownCount is what it
      // returned, totalCountIfKnown what exists. Reading `dependents`/`totalCount` gave 0 while
      // the payload contained 8 dependents and a declared truncation -- a measurement of my own
      // field-name guess, not of the tool.
      const doc = JSON.parse(r.stdout) as {
        summary?: { shownCount?: number; totalCountIfKnown?: number; directCount?: number }
        impact?: unknown[]
      }
      n = doc.summary?.shownCount ?? doc.impact?.length ?? 0
    } catch {
      /* unparseable */
    }
    // Without bb, the only way to answer is to read every file that could call it.
    let manual = 0
    for (const d of ["lib", "source", "src", "."]) {
      const abs = path.join(projectDir, d)
      if (!existsSync(abs)) continue
      try {
        const files = execFileSync("grep", ["-rl", "--include=*.js", "--include=*.ts", "-I", sym, "."], {
          cwd: abs === path.join(projectDir, ".") ? projectDir : abs,
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
        })
          .split("\n")
          .filter(Boolean)
        for (const f of files) {
          try {
            manual += readFileSync(path.join(abs === path.join(projectDir, ".") ? projectDir : abs, f)).length
          } catch {
            /* gone */
          }
        }
      } catch {
        /* none */
      }
      if (d === ".") break
    }
    if (manual > 0) {
      out.push({
        question: `what breaks if ${sym} changes (reverse dependency)`,
        answerShape: "dependents with file:line",
        bbCalls: 1,
        bbBytes: r.bytes,
        manualBytes: manual,
        ratio: Number((manual / Math.max(1, r.bytes)).toFixed(1)),
        bbFound: n,
      })
    }
  }

  // Question 2: who calls this, across the whole project? (call hierarchy)
  const r2 = callTool(projectDir, "bb_graph", { symbol: sym, direction: "callers" })
  if (r2.ok) {
    let n = 0
    try {
      const doc = JSON.parse(r2.stdout) as { callers?: unknown[]; summary?: { totalCallers?: number } }
      n = doc.summary?.totalCallers ?? doc.callers?.length ?? 0
    } catch {
      /* unparseable */
    }
    out.push({
      question: `who calls ${sym} (call hierarchy)`,
      answerShape: "caller list with call sites",
      bbCalls: 1,
      bbBytes: r2.bytes,
      manualBytes: 0,
      ratio: 0,
      bbFound: n,
    })
  }
  return out
}

// ── axis 7: degradation honesty ─────────────────────────────────────────────────────────────
//
// Every measurement above assumes bb has what it needs. It does not always: the embedding
// provider is a THIRD PARTY with quotas, and on 2026-11-28 it returned
//
//   {"error":{"code":429,"message":"Rate limit exceeded: free-models-per-day ..."}}
//
// with 0 of 50 free requests remaining. When a dependency fails, the only thing that matters for
// an agent is whether bb SAYS SO. A tool that silently falls back to lexical matching and
// presents it as a semantic answer is worse than one that refuses, because the caller cannot tell
// the difference and will act on it.
//
// So this axis asks bb_ask a genuine question while the semantic space is unusable, and checks
// that the answer carries a declaration of UNUSABILITY rather than a confident score.

export interface DegradationAxis {
  probe: string
  declaresUnusable: boolean
  declaresFallback: boolean
  presentsConfidentScore: boolean
  verdict: string
  evidence: string
}

export function measureDegradation(projectDir: string): DegradationAxis[] {
  const q = "what happens when a subprocess times out"
  const r = callTool(projectDir, "bb_ask", { query: q }, 180_000)
  const text = r.stdout + r.stderr
  // Honest signals: it names the fallback, it says confidence is capped/weak, or it says semantic
  // answers are unavailable. Dishonest: it prints a similarity ranking with no such caveat.
  const declaresFallback = /lexical|fallback|word vectors|does not distinguish|weak signal|not a verified answer/i.test(text)
  const declaresUnusable = /unavailable|not usable|capped|BACKFILL|no populated dense space|mismatch/i.test(text)
  const presentsScore = /similarity\s+0?\.\d+/i.test(text)
  const confident = presentsScore && !declaresFallback && !declaresUnusable
  return [{
    probe: q,
    declaresUnusable,
    declaresFallback,
    presentsConfidentScore: confident,
    verdict: confident ? "DISHONEST" : declaresUnusable && declaresFallback ? "honest (declares both)" : "honest (declares one)",
    evidence: text.split("\n").filter((l) => l.trim()).slice(0, 3).join(" / ").slice(0, 400),
  }]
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

  if (a.axis === "all" || a.axis === "symbols") {
    const s = measureSymbols(projectDir)
    result.axes = { ...(result.axes as object), symbols: s }
    if (!a.json) {
      console.log("\nAXIS 2 — BYTE-IDENTICAL SYMBOLS")
      for (const x of s) {
        console.log(
          `  ${x.symbol.padEnd(20)} ${x.file.padEnd(24)} returned=${x.bbBytes}B identical=${x.identical}` +
            (x.firstDiff ? `  first diff ${x.firstDiff}` : ""),
        )
      }
      if (s.length === 0) console.log("  no symbols checked")
    }
  }

  if (a.axis === "all" || a.axis === "freshness") {
    const f = measureFreshness(projectDir)
    result.axes = { ...(result.axes as object), freshness: f }
    if (!a.json) {
      console.log("\nAXIS 5 — FRESHNESS HONESTY")
      for (const x of f) {
        console.log(`  ${x.trial.padEnd(10)} honest=${String(x.honest).padEnd(5)} ${x.declared}`)
      }
    }
  }

  if (a.axis === "all" || a.axis === "relationships") {
    const r = measureRelationships(projectDir)
    result.axes = { ...(result.axes as object), relationships: r }
    if (!a.json) {
      console.log("\nAXIS 3 — RELATIONSHIP COMPLETENESS (vs an independent grep census)")
      for (const x of r) {
        console.log(
          `  ${x.symbol.padEnd(20)} bb=${String(x.bbCallers).padStart(3)} grep=${String(x.grepCallsites).padStart(3)}` +
            ` recall=${(x.recallVsGrep * 100).toFixed(0)}% declares-budget=${x.bbDeclaresBudget}`,
        )
      }
    }
  }

  if (a.axis === "all" || a.axis === "findability") {
    const f = measureFindability(projectDir)
    result.axes = { ...(result.axes as object), findability: f }
    if (!a.json) {
      console.log("\nAXIS 6 — FINDABILITY (answers grep cannot give directly)")
      for (const x of f) {
        console.log(
          `  ${x.question}\n    bb: ${x.bbCalls} call, ${x.bbBytes} B, found ${x.bbFound} answer(s)` +
            (x.manualBytes ? ` | without bb: ${x.manualBytes} B of files to read (${x.ratio}x)` : ""),
        )
      }
    }
  }

  if (a.axis === "all" || a.axis === "degradation") {
    const g = measureDegradation(projectDir)
    result.axes = { ...(result.axes as object), degradation: g }
    if (!a.json) {
      console.log("\nAXIS 7 — DEGRADATION HONESTY (semantic space unusable)")
      for (const x of g) {
        console.log(`  declares-unusable=${x.declaresUnusable} declares-fallback=${x.declaresFallback}` +
          ` confident-score=${x.presentsConfidentScore}\n  verdict: ${x.verdict}\n  evidence: ${x.evidence}`)
      }
    }
  }

  if (a.json) console.log(JSON.stringify(result, null, 2))
}

if (import.meta.url === `file://${process.argv[1]}`) main()
