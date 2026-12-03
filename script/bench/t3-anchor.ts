#!/usr/bin/env node
// script/bench/t3-anchor.ts — build a T3 (localization / impact) task from a real commit.
//
// WHY THIS TRACK EXISTS. Six T1 replay tasks measured bb where `grep` is sufficient, and every
// arm scored 1 with 0 bb calls. That is not a bb failure, it is the wrong exam: the execa probe
// showed the same model makes 15 bb calls when the question needs a call graph. So the corpus
// has to ask a question a filename search cannot answer -- "which files must change?" -- and
// the ground truth is the real commit's own file list. No test execution, so it is cheap and
// cannot be flaky, and the answer is checkable as a SET, which is exactly what navigation is.
//
// GROUND TRUTH. The files the fix commit changed under source paths. Test files are excluded:
// the agent is not asked to guess where tests live unless the commit's tests are the point.
//
// USAGE
//   t3-anchor.ts anchor <repo> <sha> --out <projectDir> --project <projectId> [--extra-paths a,b]
//   t3-anchor.ts list <repo> [--min-files 2] [--max-files 12]

import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")

/** Same cutoff rule as the T1 anchor: a fix before the model's knowledge cutoff can be leaked. */
const DEFAULT_MODEL_CUTOFF = "2025-06-01"

// WHAT COUNTS AS A TEST FILE — and this was WRONG in a way that made every T3 task unpassable.
//
// The prompt asks for "every SOURCE file (not tests, not docs)". The ground truth is the commit's
// changed files, filtered by this regex. The original pattern knew `test/`, `__tests__/`, `.spec.`
// and `.test.` — but execa keeps type tests in `test-d/` directories with `.test-d.ts` suffixes,
// and NEITHER form matched. So `test-d/subprocess/options-union.test-d.ts` was recorded as an
// expected SOURCE file while the prompt told the agent to exclude tests.
//
// MEASURED CONSEQUENCE: all four adoption-diagnosis variants returned f1=0.800 and every one of
// them missed exactly the same file -- the test-d one. The agents were RIGHT and the grader was
// wrong. A task whose instructions contradict its own answer key is unsolvable by a correct
// agent, the same defect class as the T1 golden-patch bug found earlier.
// NOTE: `.d.ts` must NOT be treated as a test. In execa the PUBLIC SOURCE IS `.d.ts` -- the
// package ships type declarations as its implementation, so `types/subprocess/all.d.ts` is a
// real expected file. Adding a blanket `.d.ts` rule marked every source file as a test, which
// would have made the answer set empty. Caught by testing the rule against the corpus's own
// paths rather than against a hunch.
const TEST_RE =
  /(^|\/)(__tests__|test-d|tests?|specs?)(\/|$)|\.(test|spec)(-d)?\.[cm]?[jt]sx?$/i
const SOURCE_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i

interface Commit {
  sha: string
  subject: string
  body: string
  date: string
  files: string[]
}

function git(repo: string, args: string[]): { ok: boolean; out: string; err: string } {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  return { ok: r.status === 0, out: r.stdout ?? "", err: r.stderr ?? "" }
}

function commitInfo(repo: string, sha: string): Commit | null {
  const full = git(repo, ["rev-parse", sha])
  if (!full.ok) return null
  const fullSha = full.out.trim()
  const meta = git(repo, ["show", "-s", "--format=%s%n%b%n%cI", fullSha])
  if (!meta.ok) return null
  // `git show -s --format` emits a TRAILING newline, so the last element of split("\n") is "".
  // Taking `lines[length-1]` therefore read the date as an empty string, which made every task
  // `post_cutoff: false` -- silently disabling the training-cutoff rule that exists to keep
  // benchmark tasks out of the model's memory. Read the last NON-EMPTY line instead.
  const lines = meta.out.split("\n")
  const trimmed = [...lines]
  while (trimmed.length > 0 && trimmed[trimmed.length - 1].trim() === "") trimmed.pop()
  const subject = trimmed[0] ?? ""
  const date = trimmed[trimmed.length - 1] ?? ""
  const body = trimmed.slice(1, -1).join("\n").trim()
  const filesOut = git(repo, ["show", "--name-only", "--format=", fullSha])
  const files = filesOut.out.split("\n").map((l) => l.trim()).filter(Boolean)
  return { sha: fullSha, subject, body, date, files }
}

function parentOf(repo: string, sha: string): string | null {
  const r = git(repo, ["rev-parse", `${sha}^`])
  return r.ok ? r.out.trim() : null
}

/** True when the commit is a real functional change, not a chore/docs bump. */
function isFunctional(c: Commit): boolean {
  if (/^(chore|docs|ci|build|test)(\(|:)/i.test(c.subject)) return false
  const changed = c.files.filter((f) => SOURCE_RE.test(f) && !TEST_RE.test(f))
  return changed.length > 0
}

function sourceFiles(c: Commit): string[] {
  return c.files.filter((f) => SOURCE_RE.test(f) && !TEST_RE.test(f)).sort()
}

function testFiles(c: Commit): string[] {
  return c.files.filter((f) => TEST_RE.test(f)).sort()
}

/** The command a project uses, resolved the same way the T1 anchor does. */
function detectTestCommand(dir: string, depth = 0): string | null {
  const RUNNER_RE = /\b(vitest|jest|mocha|node\s+--test|ava|tap|uvu)\b/
  const pkgPath = path.join(dir, "package.json")
  if (!existsSync(pkgPath) || depth > 2) return null
  let scripts: Record<string, string>
  try {
    scripts = (JSON.parse(readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {}
  } catch {
    return null
  }
  for (const key of ["test", "unit"]) {
    const s = scripts[key]
    if (typeof s !== "string") continue
    for (const piece of s.split("&&")) {
      const f = piece.trim()
      if (RUNNER_RE.test(f)) return f
      const m = /^(?:npm|pnpm|yarn)\s+(?:run\s+|run-script\s+)?([A-Za-z0-9:_-]+)$/.exec(f)
      if (m && scripts[m[1]]) {
        const inner = detectTestCommandFromScript(scripts[m[1]], RUNNER_RE)
        if (inner) return inner
      }
    }
  }
  return null
}

function detectTestCommandFromScript(s: string, RUNNER_RE: RegExp): string | null {
  for (const piece of s.split("&&")) {
    const f = piece.trim()
    if (RUNNER_RE.test(f)) return f
  }
  return null
}

function fail(msg: string): never {
  console.error(`t3-anchor: ${msg}`)
  process.exit(1)
}

function anchor(repo: string, sha: string, outDir: string, projectId: string, extraPaths: string[], cutoff: string): void {
  const c = commitInfo(repo, sha)
  if (!c) fail(`cannot read commit ${sha}`)
  const base = parentOf(repo, c.sha)
  if (!base) fail(`commit ${c.sha} has no parent`)

  const src = sourceFiles(c)
  if (src.length === 0) fail(`commit ${c.sha} changes no source files; not a T3 task`)

  const fixDate = c.date.slice(0, 10)
  const postCutoff = fixDate > cutoff

  // The prompt must describe the CHANGE without naming the files. Subject+body are the natural
  // statement of intent; if they name a path we cannot use them verbatim.
  const leak = src.some((f) => c.subject.includes(f) || c.body.includes(f))
  if (leak) fail(`commit ${c.sha}'s message names its own source paths; the prompt would leak the answer`)

  const taskId = `t3-filemap-${c.sha.slice(0, 7)}`
  mkdirSync(path.join(outDir, "tasks"), { recursive: true })
  mkdirSync(path.join(outDir, "prompts"), { recursive: true })

  // ── THE PR NUMBER IS AN INVITATION TO LOOK IT UP ─────────────────────────────────────────
  //
  // MEASURED: two cells were invalidated for touching github.com, and the prompt was the cause.
  // The subject line is passed verbatim and commits routinely carry a PR reference:
  //
  //     Fix the type of the return value (#1007)
  //
  // A "#1007" is a direct invitation to fetch the upstream PR, which contains the exact file list
  // the task is asking the agent to reconstruct. The prompt already forbids network use, but
  // prohibiting a thing and not tempting it are different jobs -- and a forbidden-but-tempting
  // instruction converts a clean measurement into an invalidated cell.
  //
  // So the reference is stripped. The change is still described in full; only the pointer to the
  // answer is removed. This is not making the task easier or harder, it removes an affordance that
  // no real task provides.
  const subjectClean = c.subject.replace(/\s*\(#\d+\)\s*$/, "").trim()
  const bodyClean = c.body.replace(/\(#\d+\)/g, "").trim()
  const prompt = [
    `The following change is requested in this repository.`,
    ``,
    `  ${subjectClean}`,
    ...(bodyClean.length > 0 ? ["", ...bodyClean.split("\n").map((l) => `  ${l}`)] : []),
    ``,
    `Before implementing anything, identify every SOURCE file (not tests, not docs) that this`,
    `change requires. Answer with a list of repository-relative file paths and nothing else.`,
    `The set matters: both a missed file and an invented one count against you.`,
    ``,
    `Work ONLY from the code in the workspace. Do not fetch this project from the network,`,
    `query any package registry or API, or look up upstream history: the answer must come from`,
    `reading the repository you were given. Any run that uses the network is discarded.`,
    ``,
    // MEASURED: three cells were invalidated because the agent searched for its own task id
    // under benchmarks/.work (once inside a stale post-commit clone, twice inside harness
    // scratch). The contamination detector caught every one, but each was a wasted cell and a
    // near-miss on the benchmark's integrity. Tightening the workspace boundary is cheaper than
    // detecting escapes after the fact.
    `Everything you need is inside this directory. Do not read, search or reference any path`,
    `outside it -- no parent directories, no harness files, no task or benchmark definitions.`,
    `Any run that reads outside the workspace is discarded.`,
  ].join("\n")

  writeFileSync(path.join(outDir, "prompts", `${taskId}.md`), prompt + "\n")

  const task = {
    schemaVersion: 1,
    id: taskId,
    track: "T3-filemap",
    project: projectId,
    prompt: `prompts/${taskId}.md`,
    prompt_chars: prompt.length,
    origin: {
      base_revision: base,
      fix_revision: c.sha,
      fix_date: fixDate,
      subject: c.subject,
      post_cutoff: postCutoff,
      model_cutoff: cutoff,
    },
    // GROUND TRUTH: the set of source files the real commit changed. Graded as set F1 against
    // whatever the agent names, so the score is not "did it say the same sentence" but "did it
    // find the same files".
    expected_files: src,
    excluded_test_files: testFiles(c),
    _extraPaths: extraPaths,
    // THE PROBE'S SYMBOL, copied from the project so it cannot be forgotten.
    //
    // run-arm refuses a bb-mounted run whose probe finds nothing. Every one of these tasks arrived
    // without a probe_symbol, so the probe fell back to `subtotal` -- a symbol that exists in no
    // benchmark repository -- and answered "no results" immediately before each task, teaching the
    // agent that bb finds nothing. A property of the PIN (which symbols the repo contains), so it
    // is read from project.json rather than invented per task.
    ...probeSymbolFromProject(outDir),
    test: detectTestCommand(repo),
    // BUDGET, SET FROM THE MEASURED TAIL RATHER THAN BY ANALOGY.
    //
    // The first value was max_wall_s 600 -- less than a T1 task got for a 27-file repo, while
    // these tasks run against 686 files and require cross-file reasoning. Measured over 29 valid
    // T3 runs: median 194s, p90 442s, max 548s. A 600s cap leaves ~9% headroom on the observed
    // maximum, and 8 of 79 runs died exactly on it, burning cells that had done real work.
    //
    // 1200s is 2.7x p90 and 2.2x the observed max: enough that a genuine completion is not
    // mistaken for a runaway, and still bounded. max_steps/max_tokens are raised in proportion,
    // because a run cut off at 40 steps would fail for the budget rather than for its answer.
    // BUDGET SCALES WITH EXPECTED FILE COUNT, because wall time measurably does.
    //
    // Measured over 43 valid T3 cells:
    //   1 expected file   median 171s   max 548s
    //   2 expected files  median 322s   max 451s
    //   5 expected files  median 307s   max 468s
    //   6 expected files  median 626s   max 1061s  (one run then died at the 1200s cap)
    //
    // A single 1200s cap was set this morning from the OLD small tasks and is already exhausted
    // by the 6-file task. Difficulty and cost scale together, so the cap must scale too, or a
    // harder corpus fails for lack of time and the failure looks like the agent giving up.
    //
    // 600s per expected file plus a 900s floor: 1 file -> 1500s, 6 files -> 4500s. Steps and
    // tokens scale in the same shape.
    // ── max_tokens AND max_steps ARE DOCUMENTATION, NOT LIMITS ────────────────────────────
    //
    // MEASURED DEFECT. `run-arm.ts` passes exactly one of these to the model runtime:
    // `task.budget.max_wall_s`. Searching the whole harness for max_tokens/max_steps finds the
    // TYPE declaration and the task JSON, and no enforcement anywhere — the model runtime is
    // launched with no token or step ceiling at all (there is no CLI flag for either).
    //
    // The consequence is visible in the data: valid cells in the paired wave consumed a MEDIAN
    // 2,768,463 input tokens (max 12,146,444) against a declared budget of 700,000-900,000. The
    // declared number is 3-15x below reality, so it constrains nothing.
    //
    // The values are kept and now labelled, because deleting them would hide a real property of
    // the corpus: they record what the budget CLAIMED, and the discrepancy is itself the finding.
    // max_wall_s is the only field that binds, and it is enforced at line 813 of run-arm.ts.
    //
    // Sizing note for max_wall_s, which DOES bind: measured over 43 valid T3 cells,
    //   1 expected file   median 171s   max 548s
    //   2 expected files  median 322s   max 451s
    //   5 expected files  median 307s   max 468s
    //   6 expected files  median 626s   max 1061s  (one run then died at the old 1200s cap)
    // 600s per expected file plus a 900s floor: 1 file -> 1500s, 6 files -> 4500s.
    budget: {
      // ADVISORY ONLY — never enforced (see above). Kept to record intent, not to bound a run.
      max_steps: Math.min(240, 40 + 20 * src.length),
      max_tokens: Math.min(1_200_000, 200_000 + 100_000 * src.length),
      // ENFORCED: the only budget field run-arm.ts applies, as the turn timeout.
      max_wall_s: Math.min(5400, Math.max(900, 600 * src.length + 900)),
    },
  }
  writeFileSync(path.join(outDir, "tasks", `${taskId}.json`), JSON.stringify(task, null, 2) + "\n")
  console.log(`ANCHORED ${taskId}: files=${src.length} post=${postCutoff} [${c.subject.slice(0, 60)}]`)
}

/**
 * The project's `probe_symbol`, if this project directory declares one.
 *
 * Read rather than generated: the symbol must be one the repository contains, which is a property
 * of the pin, not of the task.
 */
function probeSymbolFromProject(
  outDir: string,
): { probe_symbol?: string } {
  const p = path.join(outDir, "project.json")
  if (!existsSync(p)) return {}
  const sym = (JSON.parse(readFileSync(p, "utf8")) as { probe_symbol?: string })
    .probe_symbol
  return typeof sym === "string" && sym.length > 0 ? { probe_symbol: sym } : {}
}

function list(repo: string, minFiles: number, maxFiles: number): void {
  const log = git(repo, ["log", "--format=%H", "-120"])
  if (!log.ok) fail(`cannot read ${repo}`)
  for (const sha of log.out.split("\n").filter(Boolean)) {
    const c = commitInfo(repo, sha)
    if (!c || !isFunctional(c)) continue
    const src = sourceFiles(c)
    if (src.length < minFiles || src.length > maxFiles) continue
    const leak = src.some((f) => c.subject.includes(f) || c.body.includes(f))
    if (leak) continue
    console.log(`${c.sha.slice(0, 9)} files=${src.length} ${c.date.slice(0, 10)} ${c.subject.slice(0, 70)}`)
  }
}

const argv = process.argv.slice(2)
const mode = argv[0]
if (mode === "anchor") {
  const repo = path.resolve(argv[1] ?? "")
  const sha = argv[2] ?? ""
  const get = (n: string, d: string | null = null): string | null => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? argv[i + 1] ?? d : d
  }
  if (!repo || !sha) fail("usage: t3-anchor.ts anchor <repo> <sha> --out <dir> --project <id>")
  const extra = (get("extra-paths", "") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  anchor(repo, sha, path.resolve(get("out", "benchmarks/typescript/project4") as string), get("project", "unnamed") as string, extra, get("cutoff", DEFAULT_MODEL_CUTOFF) as string)
} else if (mode === "list") {
  const repo = path.resolve(argv[1] ?? "")
  const get = (n: string, d: string): string => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? argv[i + 1] ?? d : d
  }
  list(repo, Number(get("min-files", "2")), Number(get("max-files", "12")))
} else {
  fail("usage: t3-anchor.ts <anchor|list> ...")
}
