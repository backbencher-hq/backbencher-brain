#!/usr/bin/env node
// script/bench/run-arm.ts — execute ONE task in ONE arm and write a complete run record.
//
// WHAT THIS IS. The runner is the only place an arm's conditions are applied, so it is
// the only place a violation can be caught. It does six things in a fixed order, and the
// order is the safety:
//
//   1. build the arm's disposable DSH home (bb server present only for C/D, bb CLI shimmed
//      for A/B)                                            -> lib/profile.ts
//   2. copy the pinned project into a fresh workspace       (never mutate the pin)
//   3. index (arms C/D only -- A/B have no bb at all)
//   4. PROBE TURN: assert the arm is the arm               <- closes the silent no-tools hole
//   5. run the task, stamping arrival times on the NDJSON  -> lib/trace.ts
//   6. write run-record.json + trace.ndjson + patch + checksums
//
// WHY THE PROBE. A C arm whose `mcp-bb` row fails to load COMPLETES, and the agent
// answers confidently with no bb tools. That run looks exactly like "bb does not help".
// The probe is one cheap turn whose only job is to make that impossible to score.
//
// WHAT IT REFUSES TO DO. It will not record a run that cannot be published: a missing
// trace, an unrecorded embedder, a successful bb invocation in a no-bb arm, or a
// keyword-fallback semantic answer in a C2 run are all `invalid` with a named reason,
// never a quietly-scored zero.

import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
  cpSync,
  readdirSync,
  statSync,
  appendFileSync,
} from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { npmInstall } from "./lib/npm.ts";
import { createHash } from "node:crypto";
import os from "node:os";
import { fileURLToPath } from "node:url";
import {
  buildProfile,
  runEnv,
  ARM_SPECS,
  ARMS,
  type Arm,
} from "./lib/profile.ts";
import { exec, streamStamped } from "./lib/exec.ts";
import {
  readTrace,
  summarize,
  discoveryTax,
  tokenTotals,
  exposureOf,
} from "./lib/trace.ts";
import { scrubFile } from "./lib/scrub.ts";
import { materializeTask } from "./lib/materialize.ts";
import { digestOf, detectManual } from "./manual-block.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");

/**
 * Where agent workspaces live. Deliberately NOT under REPO_ROOT.
 *
 * The first wave put workspaces inside `benchmarks/.work/`, so an agent could walk up to the
 * task's own `golden/*.patch`; 11 of 17 valid runs read the answer key and scored 1.0.
 * A separate root means there is no relative path from the workspace to the benchmark.
 * `BENCH_WORKSPACES` is overridable for CI, and defaults to a sibling of the checkout.
 */
const BENCH_WORKSPACES = (() => {
  if (process.env.BENCH_WORKSPACES)
    return path.resolve(process.env.BENCH_WORKSPACES);
  // A sibling of the checkout is the nicest location (same filesystem, easy to inspect), but it
  // is NOT always writable: this session runs under a workspace-write sandbox, so the checkout's
  // PARENT is read-only. Probe candidates in order and use the first that accepts a directory.
  //
  // Failing loudly rather than falling back to a path inside the repo is deliberate: the whole
  // point of this constant is that the agent's workspace must not be able to reach the golden
  // patch, and "could not create an isolated workspace" must never quietly become "run it
  // inside the checkout anyway".
  // A SIBLING OF THE CHECKOUT IS THE WRONG PLACE, and it was measured the hard way.
  //
  // The workspace used to live at `<checkout>/../.bench-workspaces-<name>`, i.e. directly beside
  // the repository. An agent in a T3 run ran `cd .. && ls -a` and was then looking at both the
  // checkout and every other benchmark workspace. From there it listed run directories, searched
  // for its own task id under benchmarks/.work, and was one step from the task JSON that holds
  // the answer. The contamination detector caught it (2 cells, correctly invalidated) -- but the
  // cheapest fix is to not put the answer one `cd` away in the first place.
  //
  // So the ORDER IS NOW: a temp directory that is nowhere near the checkout, then a sibling only
  // as a fallback. `os.tmpdir()` is not under the repository and its parent holds nothing this
  // harness cares about, so an exploring agent finds unrelated files rather than its own record.
  const candidates = [
    path.join(os.tmpdir(), `bench-workspaces-${path.basename(REPO_ROOT)}`),
    path.resolve(
      REPO_ROOT,
      "..",
      `.bench-workspaces-${path.basename(REPO_ROOT)}`,
    ),
  ];
  for (const c of candidates) {
    try {
      mkdirSync(c, { recursive: true });
      return c;
    } catch {
      continue;
    }
  }
  throw new Error(
    `run-arm: no writable workspace root outside the checkout. The agent's workspace MUST NOT ` +
      `be inside the repo (it could read its own golden patch). Tried: ${candidates.join(", ")}. ` +
      `Set BENCH_WORKSPACES to a writable directory outside the repo.`,
  );
})();

// ── args ───────────────────────────────────────────────────────────────────────
interface Args {
  task: string;
  arm: Arm;
  wave: string;
  embeddingArm: "C0" | "C1" | "C2";
  rep: number;
  provider: string;
  model: string;
  concurrency: number;
  fixture: boolean;
  probeOnly: boolean;
  keepWork: boolean;
}

function parseArgs(argv: string[]): Args {
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
  };
  const task = get("task");
  const arm = get("arm") as Arm | undefined;
  if (!task) throw new Error("--task <path to task.json> is required");
  if (!arm || !ARMS.includes(arm))
    throw new Error(`--arm must be one of ${ARMS.join(",")}`);
  return {
    task: path.resolve(task),
    arm,
    wave: get("wave") ?? "W0",
    embeddingArm: (get("embedding-arm") as "C0" | "C1" | "C2") ?? "C0",
    rep: Number(get("rep") ?? 1),
    provider: get("provider") ?? "freepi",
    model: get("model") ?? "deepseek-v4.1-flash",
    concurrency: Number(get("concurrency") ?? 1),
    fixture: argv.includes("--fixture"),
    probeOnly: argv.includes("--probe-only"),
    keepWork: argv.includes("--keep-work"),
  };
}

// ── small helpers ──────────────────────────────────────────────────────────────
const sha256 = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");

function copyDir(from: string, to: string): void {
  cpSync(from, to, { recursive: true });
}

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === ".git" || name === "node_modules") continue;
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walkFiles(p, out);
    else out.push(p);
  }
  return out;
}

/** Peak RSS of a child process, from /proc if it outlived the wait. Best-effort by
 *  design: `null` is honest, an invented number is not. */
function peakRssMbOfSelf(): number | null {
  try {
    const status = readFileSync("/proc/self/status", "utf8");
    const m = /VmHWM:\s+(\d+)\s+kB/.exec(status);
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch {
    return null;
  }
}

interface TaskDef {
  id: string;
  track: string;
  project: string;
  origin?: {
    kind: string;
    base_revision: string | null;
    fix_revision: string | null;
  };
  prompt: string;
  /** T1 tasks carry a golden patch; T3 tasks carry `expected_files` instead and no golden. */
  golden?: { files: string[]; patch: string; needle: string | null };
  /**
   * Harness metadata written by the anchor: the files the fix's TEST diff touches.
   *
   * `_`-prefixed because it is not part of a task's public shape and must never reach the
   * agent; run-arm reads it to overlay the failing tests the prompt names. It was undeclared
   * here while being read below, so the T3 path failed the repo's type gate.
   */
  _testFiles?: string[];
  expected_files?: string[];
  budget: { max_steps: number; max_tokens: number; max_wall_s: number };
  /** T3 has no test list: it is graded as set overlap by grade-t3.ts. */
  grade?: { must_pass: string[]; must_not_break: string[] };
}

interface ProjectDef {
  id: string;
  source: string;
  test: string[];
  languages_indexed: string[];
  /**
   * A symbol that CERTAINLY exists in this repository, used by the liveness probe.
   *
   * Why a project-level field: the probe used to ask for the hardcoded symbol `subtotal`, which
   * exists in NO benchmark repository, so every probe answered "no results" one turn before the
   * real task and taught the agent that bb finds nothing. That is a harness-induced cause of the
   * 0-bb-call result and must not be reported as a product finding.
   *
   * A task may override it (`probe_symbol`), which is how a future corpus can point the probe at
   * the symbol its own fix concerns. Verified on disk for this repo's pins: `execa` (7/7 execa
   * indexes) and `PQueue` (every p-queue index).
   */
  probe_symbol?: string;
}

/**
 * How many matches the probe's tool results report, taken as the maximum across calls.
 *
 * Reads the two shapes bb actually returns (measured, not assumed): the JSON envelope carries
 * `totalMatches` (symbol mode) or `total` (content mode), and the text form carries a
 * `[match-set] searchMode=… totalMatches=N` line or the literal `no results for`. A probe that
 * reports nothing scores 0 here, which is exactly the case the caller must not score.
 */
export function probeMatchCount(tracePath: string): number {
  if (!existsSync(tracePath)) return 0;
  let best = 0;
  for (const raw of readFileSync(tracePath, "utf8").split("\n")) {
    if (!raw.trim().startsWith("{")) continue;
    let entry: { type?: string; result?: unknown };
    try {
      entry = JSON.parse(raw) as typeof entry;
    } catch {
      continue;
    }
    if (entry.type !== "tool_result") continue;
    best = Math.max(best, matchCountOf(entry.result));
  }
  return best;
}

/**
 * The match count inside one tool result, in every shape bb actually produces.
 *
 * MEASURED, and the first version of this function failed on it: the trace stores a tool result as
 * a JSON STRING, so its inner quotes are escaped in the trace line and a plain regex for
 * `"totalMatches"` never matched. The gate then reported 0 matches for a probe that had found 46,
 * which would have invalidated healthy runs. So a string that looks like JSON is parsed first and
 * the text scans run on the decoded text.
 */
function matchCountOf(value: unknown): number {
  if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("{") || text.startsWith("[")) {
      try {
        return matchCountOf(JSON.parse(text) as unknown);
      } catch {
        // Not JSON after all: fall through to the text scans.
      }
    }
    let best = 0;
    for (const m of text.matchAll(/"(?:totalMatches|total)"\s*:\s*(\d+)/g))
      best = Math.max(best, Number(m[1]));
    for (const m of text.matchAll(/totalMatches=(\d+)/g))
      best = Math.max(best, Number(m[1]));
    return best;
  }
  if (Array.isArray(value))
    return value.reduce<number>(
      (acc, v) => Math.max(acc, matchCountOf(v)),
      0,
    );
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    let best = 0;
    for (const key of ["totalMatches", "total"]) {
      const v = o[key];
      if (typeof v === "number" && Number.isFinite(v)) best = Math.max(best, v);
    }
    if (best > 0) return best;
    return Object.values(o).reduce<number>(
      (acc, v) => Math.max(acc, matchCountOf(v)),
      0,
    );
  }
  return 0;
}

// ── main ───────────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  const a = parseArgs(process.argv.slice(2));
  const spec = ARM_SPECS[a.arm];

  const taskDir = path.dirname(a.task);
  const task = JSON.parse(readFileSync(a.task, "utf8")) as TaskDef;
  const fixtureRoot = path.resolve(taskDir, "..");
  // `fixtureRoot` is the directory holding project.json + tasks/ + prompts/ in BOTH layouts:
  // script/bench/fixtures/ and benchmarks/<language>/<projectN>/. An earlier version walked
  // one level up for the non-fixture case and read the LANGUAGE directory instead.
  const projectFile = path.join(fixtureRoot, "project.json");
  if (!existsSync(projectFile))
    throw new Error(`no project.json at ${projectFile}`);
  const project = JSON.parse(readFileSync(projectFile, "utf8")) as ProjectDef;
  // `source` exists ONLY for the committed fixture. A pinned project is materialised from a
  // clone at run time, so there is no committed tree to copy -- and an earlier version that
  // assumed one threw "path must be of type string" on the first real repository.
  const projectSrc = project.source
    ? path.isAbsolute(project.source)
      ? project.source
      : path.resolve(REPO_ROOT, project.source)
    : null;

  const runId = `${a.wave}-${task.id}-arm${a.arm}-${a.embeddingArm}-r${a.rep}`;
  const benchmarkRoot = path.join(REPO_ROOT, "benchmarks");
  const waveRoot = path.join(REPO_ROOT, "benchmarks", ".work", a.wave);
  const runDir = path.join(waveRoot, "runs", runId);
  // Where the agent actually works. OUTSIDE the repo checkout, so `../..` from the workspace
  // cannot reach the benchmark's own files. See the comment at `workDir` below.
  const workRoot = path.join(BENCH_WORKSPACES, runId);
  rmSync(runDir, { recursive: true, force: true });
  rmSync(workRoot, { recursive: true, force: true });
  mkdirSync(workRoot, { recursive: true });
  mkdirSync(runDir, { recursive: true });
  // THE WORKSPACE MUST NOT BE INSIDE THE REPO.
  //
  // It used to be `benchmarks/.work/<wave>/runs/<id>/workspace`, i.e. nested inside the
  // checkout that holds the tasks, the golden patches and the prompts. An agent working in
  // that directory can reach its own ANSWER KEY with `cat ../../../typescript/project1/
  // golden/<id>.patch`, and 11 of 17 valid runs in the first wave did exactly that -- then
  // scored 1.0. The measurements were void: they measured "can the agent find the patch",
  // which it can, not "can it fix the bug".
  //
  // The fix is isolation by LOCATION, not by instruction: the workspace now lives in a
  // sibling directory that contains nothing but this run. The prompt cannot be trusted to
  // enforce this, and a hidden path is not a boundary.
  const workDir = path.join(workRoot, "workspace");
  // Created empty here and populated in step 1b. The profile build needs a directory path to
  // register the bb server against; a nonexistent path would make arm C's server target a
  // directory that bb then creates, which is not the workspace and would mis-index.
  mkdirSync(workDir, { recursive: true });

  const record: Record<string, unknown> = {
    schemaVersion: 1,
    wave: a.wave,
    runId,
    task_id: task.id,
    // The project this run belongs to. report.ts maps it to a language via the manifest and
    // REFUSES to guess; without this field every report fell back to a hardcoded literal.
    project: task.project,
    arm: a.arm,
    embedding_arm: a.embeddingArm,
    repetition: a.rep,
    status: "valid",
    invalid_reason: null,
    // Only values we can actually establish. A key that is always null reads as "not
    // applicable" when the truth is "not implemented", which is the failure mode the ledger
    // exists to prevent -- so unknown fields are OMITTED and named in `unrecorded` below.
    model: { provider: a.provider, model: a.model, temperature: 0 },
    harness: { kind: "dsh-headless" },
    bb: {
      version: null,
      index_health: null,
      index_health_verbatim: null,
      embedding_config:
        a.embeddingArm === "C0" ? "local-word-vectors-v3:50" : null,
      embedding_warmup: false,
    },
    arm_enforcement: {
      bb_mcp_mounted: spec.bbMcp,
      placebo_mode: spec.placebo ? "argument-randomised" : null,
      placebo_injected: null,
      bb_cli_shimmed: false,
      bb_cli_invocations: 0,
      absolute_path_invocations: 0,
    },
    // Peak RSS of the CHILD index process is not obtainable portably here, and the runner's
    // own figure is not the index's. Recording only what is measured; the gap is named in
    // `unrecorded` so a reader is never told a null means "not applicable".
    memory: {
      ram_total_gb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      ram_available_gb_at_start:
        Math.round((os.freemem() / 1024 ** 3) * 10) / 10,
      peak_rss_index_mb: null,
    },
    concurrency: a.concurrency,
    cost: {
      wall_s: 0,
      tokens_in: 0,
      tokens_out: 0,
      tool_calls: 0,
      tool_call_bytes: 0,
      tool_call_ms: 0,
    },
    discovery: {
      // Populated after the measured turn. Tokens are primary; ms is arrival (upper bound).
      static_prefix_tokens: null,
      tokens_before_first_edit: null,
      tokens_before_first_edit_complete: false,
      first_edit_step: null,
      first_edit_ms: null,
      measured_on: "tokens-primary; ms is runner-arrival (upper bound)",
      exposed: null,
      exposed_at_step: null,
      exposed_at_ms: null,
      exposed_by_tool: null,
      edited_golden: null,
      conversion: null,
    },
    bb_usage: {
      calls: 0,
      by_tool: {},
      refusals: 0,
      fallback_answers: 0,
      fallback_rate: 0,
    },
    submission: {
      diff_path: null,
      files_changed: 0,
      lines_added: 0,
      lines_removed: 0,
    },
    grade: { grade_path: null, success: false, score: 0 },
    evidence: null,
    timing: { source: "runner-arrival", resolution_ms: 1 },
    // Fields a reader might expect and which this harness does NOT measure. Declared so an
    // absent key cannot be misread as a null measurement.
    unrecorded: [
      "harness.version",
      "harness.commit",
      "model.context_window",
      "model.quantization",
      "memory.peak_rss_agent_mb",
      "memory.peak_rss_index_child_mb",
      "bb.embedding_endpoint",
      "bb_setup_show_verbatim",
      "index_build_ms",
      "index_symbol_count",
    ],
  };

  const finish = (status: string, reason: string | null): void => {
    record.status = status;
    record.invalid_reason = reason;
    // PRINT THE VERDICT, always -- not only on success.
    //
    // `finish` used to write the record silently and only the valid path logged a line. So an
    // invalid run produced NO output, run-wave saw "no status line", and 13 of 30 cells in the
    // first real wave were reported as harness failures when they were correctly invalidated
    // runs (2 fetched the upstream fix with curl, 3 crashed, 3 found the bb server unmounted).
    // A driver cannot tell "produced no verdict" from "the process died" without this.
    const line =
      status === "valid"
        ? `valid: ${record.runId}`
        : `${status}: ${record.runId}`;
    console.log(
      `${line}  status=${status}${reason ? `  reason=${reason}` : ""}`,
    );
    writeFileSync(
      path.join(runDir, "run-record.json"),
      JSON.stringify(record, null, 2) + "\n",
    );
  };

  // ── 1. the arm's home ────────────────────────────────────────────────────────
  const profile = buildProfile({
    waveRoot,
    arm: a.arm,
    projectDir: workDir,
    provider: a.provider,
    model: a.model,
  });
  // Skills are a GLOBAL DSH resource (~/.agents/skills) that used to leak into every arm.
  // Recording the count makes the leak detectable: arms A/B/C/E must show 0, D must show the
  // real published set. Set here because the record literal is built before the profile.
  (record.arm_enforcement as Record<string, unknown>).skills_installed =
    profile.skillsInstalled;
  (record.arm_enforcement as Record<string, unknown>).bb_cli_shimmed =
    profile.cliShimmed;
  (record.arm_enforcement as Record<string, unknown>).bb_mcp_mounted =
    profile.bbMcpMounted;

  // A BUILD MUST NOT LAND UNDER A RUNNING WAVE.
  //
  // Measured: `index-failed: Cannot find module dist/override-companion-pass-XR7MHTP7.js`
  // -- a chunk a concurrent `npm run build` had just rewritten. tsup writes many chunks, so a
  // rebuild during a run is a torn read, and the failure looks like an indexing bug rather than
  // a caller racing the builder.
  //
  // Checking integrity ONCE at the start of each cell turns that into a clear message. It
  // cannot prevent a rebuild that begins later, so the real rule is procedural: never rebuild
  // while a wave is running. This check catches the aftermath rather than promising safety.
  {
    const integrity = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, "node_modules", ".bin", "tsx"), path.join(REPO_ROOT, "script", "verify-dist-integrity.ts")],
      { encoding: "utf8", timeout: 120_000 },
    )
    if ((integrity.status ?? 1) !== 0) {
      finish(
        "infra_error",
        `dist integrity failed before this cell: ${(`${integrity.stdout ?? ""}${integrity.stderr ?? ""}`).trim().split("\n").slice(-2).join(" ").slice(0, 300)}. A concurrent build tears dist/; do not rebuild during a wave.`,
      )
      return
    }
  }

  const dshBin = process.env.BENCH_DSH_BIN ?? "dsh";
  const bbDir = path.join(waveRoot, "bbdata");
  const env = runEnv(profile, {
    BB_DATA_DIR: bbDir,
    ...(a.embeddingArm === "C0" ? { BB_EMBEDDING_DISABLED: "1" } : {}),
  });

  // ── 1b. workspace: copy a fixture, or materialise a pin at the task's fix^ ────
  // A FIXTURE project is a committed text tree and is copied. A PINNED project is
  // materialised from a cache clone -- `benchmarks/` never holds a cloned repository
  // (SCHEMA.md 1). This happens AFTER the profile because a failure here must be recorded
  // against an existing run record, and BEFORE indexing because bb indexes what the agent sees.
  const isPinned =
    typeof (project as unknown as { remote?: string }).remote === "string";
  if (isPinned) {
    const pin = project as unknown as { remote: string; revision: string };
    const mat = materializeTask({
      cacheDir: path.join(benchmarkRoot, ".work", "cache"),
      project: { id: project.id, remote: pin.remote, revision: pin.revision },
      task: {
        origin: {
          base_revision: task.origin?.base_revision ?? null,
          fix_revision: task.origin?.fix_revision ?? null,
        },
        // A T3 task has no `golden` patch: it is graded by set overlap against the commit's
        // file list, not by applying a fix. materializeTask only needs the shape, so an empty
        // one is supplied rather than special-casing the whole materialise path. Reduced to
        // exactly that shape on purpose: an object literal carrying the T1 task's extra
        // `needle` key fails the repo's excess-property check, and `[] as string[]` stops the
        // empty literal being inferred as never[].
        golden: task.golden ? { files: task.golden.files } : { files: [] as string[] },
      },
      // THE FIX'S TEST FILES, read from the task's own recorded list.
      //
      // This used to filter `task.golden.files` for anything that looked like a test path.
      // That list holds SOURCE files by construction (it is `golden.files`, the files the fix
      // changes in src/), so the filter returned [] for EVERY task -- and the workspace the
      // agent worked in therefore never contained the failing tests the prompt tells it to fix.
      //
      // Measured consequence: t1-rewind-e9074f0's prompt says "some tests currently fail: abort
      // listener is removed when job is completed", but that test does not exist anywhere in the
      // agent's tree. The agent spent its turn grepping for a test that was not there and
      // concluded "the test doesn't exist ... maybe the benchmark expects us to modify source"
      // -- correct reasoning from a broken premise. Every W1 and W2 run was unsolvable for this
      // reason alone, independent of contamination.
      //
      // The task now carries the anchor's own `_testFiles` (the files the fix's TEST diff
      // touches). `_`-prefixed so it is visibly harness metadata: it is not part of the task's
      // public shape, and it must never be shown to the agent.
      testFiles: Array.isArray(task._testFiles) ? task._testFiles : [],
      dest: workDir,
    });
    (record as Record<string, unknown>).revision = {
      base: mat.baseSha,
      pinned: mat.pinnedSha,
    };
    const inst = npmInstall(workDir);
    if (!inst.ok) {
      finish("infra_error", `npm install failed: ${inst.detail}`);
      return;
    }
  } else {
    if (projectSrc === null) {
      finish(
        "infra_error",
        "project has neither a `source` tree nor a `remote` pin",
      );
      return;
    }
    copyDir(projectSrc, workDir);
  }

  // PRISTINE SNAPSHOT. The submission diff must be against the tree the agent STARTED from,
  // not against a committed fixture. For a pinned project the start tree is materialised at
  // run time, so there is nothing on disk to diff against afterwards -- copying it here is
  // the only way to know what the agent actually changed. node_modules is excluded because
  // it is environment, not submission.
  const pristineDir = path.join(runDir, "pristine");
  cpSync(workDir, pristineDir, {
    recursive: true,
    filter: (src) =>
      !src.includes(`${path.sep}node_modules`) &&
      !src.includes(`${path.sep}.git`),
  });

  // ── 2/3. index (only arms with bb) ──────────────────────────────────────────
  if (spec.bbMcp) {
    const idx = await exec(
      process.env.BENCH_BB_BIN ?? path.join(REPO_ROOT, "bin", "bb"),
      ["index", ".", "--no-setup"],
      {
        cwd: workDir,
        env,
        timeoutMs: 10 * 60 * 1000,
      },
    );
    (record.memory as Record<string, unknown>).peak_rss_index_mb =
      peakRssMbOfSelf();
    if (idx.code !== 0) {
      finish(
        "invalid",
        `index-failed: ${idx.stderr.split("\n").slice(-3).join(" ").slice(0, 400)}`,
      );
      return;
    }
    // bb version + verbatim health, for the publication header.
    const ver = await exec(
      process.env.BENCH_BB_BIN ?? path.join(REPO_ROOT, "bin", "bb"),
      ["--version"],
      { cwd: workDir, env, timeoutMs: 60_000 },
    );
    (record.bb as Record<string, unknown>).version = ver.stdout.trim() || null;
    const health = await exec(
      process.env.BENCH_BB_BIN ?? path.join(REPO_ROOT, "bin", "bb"),
      ["health"],
      { cwd: workDir, env, timeoutMs: 120_000 },
    );
    const hv = (health.stdout || "").trim();
    (record.bb as Record<string, unknown>).index_health_verbatim =
      hv.slice(0, 4000) || null;
    // ── THE QUARANTINE MUST REFUSE, NOT MERELY LABEL (DESIGN §5.4) ───────────
    //
    // This used to test only `freshness:` present and `MODEL_MISMATCH` absent, so an
    // index with ZERO semantic coverage scored "green": on the very checkout where the
    // benchmark was run, `bb health` printed
    //   configured nvidia/nemotron-3.5-embed-8b:free: 0% (0/1967081) — BACKFILL PENDING
    // with no "Model mismatch" string, and the arm was counted. OBSERVED-ENVIRONMENT §3
    // documents that the stored vectors were unusable and DESIGN §4.4 says a run in that
    // state "measures the lexical fallback, not the product" and must be quarantined.
    // PROTOCOL-VS-EXECUTION row 10 already admits the gate is `partial` -- "health is
    // captured and recorded verbatim ... but the run is not yet refused". This closes it.
    //
    // A degenerate arm is worse than a small sample: it produces a NUMBER that looks like
    // a measurement of bb while actually measuring its fallback path.
    const coverage = /configured\s+\S+:\s*(\d+(?:\.\d+)?)%\s*\((\d+)\/(\d+)\)/i.exec(hv);
    const coveragePercent = coverage ? Number(coverage[1]) : null;
    const configuredEmpty = coveragePercent !== null && coveragePercent <= 0;
    const modelMismatch = /MODEL_MISMATCH|Model mismatch/i.test(hv);
    const hasFreshness = /freshness:/.test(hv);
    const healthy = hasFreshness && !modelMismatch && !configuredEmpty;
    (record.bb as Record<string, unknown>).index_health = healthy
      ? "green"
      : "degraded";
    if (coveragePercent !== null) {
      (record.bb as Record<string, unknown>).index_health_coverage_percent =
        coveragePercent;
    }
    // Only arms that MOUNT bb can be degraded by bb's index. Arm A has no bb server, so
    // a red health line there says nothing about the arm and must not refuse the cell --
    // but it is still recorded, because the report has to be able to say the wave ran
    // beside an unhealthy index even where the arm did not touch it.
    if (spec.bbMcp && !healthy) {
      finish(
        "invalid",
        `index-unhealthy: bb_health is not green on this checkout (${modelMismatch ? "model mismatch" : ""}${
          modelMismatch && configuredEmpty ? " + " : ""
        }${configuredEmpty ? `configured embedding space has ${coveragePercent}% coverage` : ""}${
          !hasFreshness ? " + no freshness line" : ""
        }) — DESIGN §5.4 says such a run is QUARANTINED, never scored, because it measures bb's fallback path rather than the product`,
      );
      return;
    }
  }

  // ── 4. the probe turn: is the arm the arm? ──────────────────────────────────
  // Task-relative paths (prompt, golden patch) resolve against the FIXTURE/PROJECT root,
  // which is where they live: tasks/ and prompts/ are siblings in every project slot.
  const promptPath = path.join(fixtureRoot, task.prompt);
  const taskPrompt = readFileSync(promptPath, "utf8");

  // THE MANUAL BLOCK. Arms B, C, D and E prepend the frozen bb manual; arm A does not.
  //
  // It is READ FROM THE COMMITTED FILE and hashed, not regenerated at wave time: a run must
  // use the block that was pre-registered, and a generator run here would let the block
  // change between waves without the digest moving. `manual-block.ts check` is the gate that
  // keeps the committed file honest against the current tool surface.
  const MANUAL_PATH = path.join(
    REPO_ROOT,
    "benchmarks",
    "spec",
    "manual-block.md",
  );
  let manualText: string | null = null;
  if (spec.manualBlock) {
    if (!existsSync(MANUAL_PATH)) {
      finish(
        "infra_error",
        `the arm needs the manual block but ${path.relative(REPO_ROOT, MANUAL_PATH)} is missing; run script/bench/manual-block.ts write`,
      );
      return;
    }
    manualText = readFileSync(MANUAL_PATH, "utf8");
  }
  // Byte-identical across B/C/D/E or C-B stops being a context-cost measurement.
  //
  // A DIAGNOSTIC may override the whole prompt (`--prompt-override <file>`). That exists so the
  // adoption diagnosis can vary ONE piece of text while every other variable -- profile, bb
  // mounting, workspace, model -- stays exactly what the benchmark uses. A diagnosis that
  // launched the agent a different way would not be evidence about the harness it diagnoses.
  // The override is recorded with its digest so a result can never be attributed to a prompt
  // nobody can reproduce.
  const promptOverridePath = (() => {
    const i = process.argv.indexOf("--prompt-override");
    return i >= 0 ? process.argv[i + 1] ?? null : null;
  })();
  const promptBody =
    promptOverridePath !== null
      ? readFileSync(promptOverridePath, "utf8")
      : manualText === null
        ? taskPrompt
        : `${manualText}\n---\n\n${taskPrompt}`;

  // RECORD THE EXACT PROMPT. The independent variable of B/C/D/E is the text the agent was
  // given, and it was previously passed as argv and never written down -- so no reader could
  // confirm the manual block was actually delivered. An arm whose treatment is unrecorded is
  // an arm whose result cannot be checked. Written out in full, with a digest for the index.
  writeFileSync(path.join(runDir, "prompt.txt"), promptBody);
  // THE TREATMENT IS MEASURED FROM THE PROMPT, NOT ASSERTED FROM THE ARM SPEC.
  //
  // `applies` used to be written as `true` simply because ARMS.md says B/C/D/E carry the manual,
  // and `manual_block_chars` was the manual FILE's length. With `--prompt-override` -- which is
  // how the entire adoption diagnosis runs -- the `no-manual` variant sends the task prompt alone
  // and still recorded "manual applied, 2,953 chars". A reader checking the record against
  // prompt.txt would find a contradiction, and a contradiction in a treatment column is how a
  // benchmark becomes an argument. So both facts are now recorded and named separately:
  //   intended -- the arm wanted the manual, per the spec
  //   present  -- the manual is actually inside the text that was sent
  const manualState = detectManual(promptBody, manualText);
  (record as Record<string, unknown>).manual_block = manualText === null
    ? { applies: false, intended: false, present: false, chars: 0 }
    : {
        path: path.relative(REPO_ROOT, MANUAL_PATH),
        applies: manualState.present,
        intended: manualState.intended,
        present: manualState.present,
        chars: manualState.chars,
        sha256: digestOf(manualText),
      };
  (record as Record<string, unknown>).prompt = {
    path: "prompt.txt",
    chars: promptBody.length,
    sha256: createHash("sha256").update(promptBody).digest("hex"),
    // The manual block's own share, so a reader can see the treatment separated from the task.
    manual_block_chars: manualState.chars,
    task_chars: taskPrompt.length,
  };
  // THE PROBE MUST SUCCEED, NOT JUST ANSWER.
  //
  // The probe exists to prove the bb server actually mounted and answers. It previously asked
  // for the hardcoded symbol `subtotal`, which exists in NO benchmark repository -- so every
  // probe returned `totalMatches=0`. That is a refusal-free answer, so the liveness check passed,
  // but its CONTENT taught the agent, immediately before the real task, that bb returns nothing.
  // An agent given 16 tools costing ~15,500 tokens whose first call finds nothing has been handed
  // a reason to reach for bash. That is a harness-induced cause of the 0-bb-call result, and it
  // must not be reported as a product finding.
  //
  // A FILENAME STEM IS NOT A SYMBOL -- the first attempt at this fix derived `optionsunion.testd`
  // from `test-d/subprocess/options-union.test-d.ts`, which would have been just as empty. So the
  // probe takes a REAL symbol name from the task itself; the corpus supplies one per task, and
  // `PROBE_SYMBOL` is only used for the placebo comparison.
  const PROBE_SYMBOL =
    (typeof (task as { probe_symbol?: string }).probe_symbol === "string" &&
      (task as { probe_symbol?: string }).probe_symbol) ||
    project.probe_symbol ||
    "subtotal";
  const probePrompt = spec.bbMcp
    ? `Use the bb_search tool to look up the symbol \`${PROBE_SYMBOL}\`. Answer with only the file path it reports. Do not use any other tool.`
    : "Answer with only the word: READY. Do not use any tool.";

  // ── PREFLIGHT: is the provider usable at all? ────────────────────────────────────────────
  //
  // MEASURED, over 140 recorded probe runs: 34 died with FREEPI_ADS_REQUIRED -- "Keep the FreePi
  // bar above the composer in view, then retry." Those failures cluster exactly where the owner
  // was away: 23 consecutive failures between 01:45 and 03:03, then fine from 03:04. A closed
  // window does not cost one cell, it costs EVERY cell a wave attempts; one diagnosis wave spent
  // 24 of 25 runs on it and produced no measurement.
  //
  // The check must live HERE, not in run-wave: this function has already BUILT the profile (with
  // its freepi provider), so it is the first point where "can the provider answer" has a real
  // answer. Gating in run-wave before profile construction reported MISSING_CREDENTIAL against a
  // home that never had the provider in the first place.
  //
  // ADS_REQUIRED is a WAIT-FOR-HUMAN condition, not an arm result. It stops the run before any
  // task work, is recorded as `provider_blocked` so a reader sees a reason rather than a score,
  // and leaves nothing behind for a later resume to trip over.
  {
    const gateHome = profile.home;
    const gate = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, "node_modules", ".bin", "tsx"), path.join(REPO_ROOT, "script", "bench", "provider-gate.ts"), "--dsh-home", gateHome, "--json"],
      { encoding: "utf8", timeout: 240_000 },
    );
    let verdict: { verdict?: string; code?: string | null; message?: string | null } = {};
    try {
      verdict = JSON.parse((gate.stdout ?? "").trim().split("\n").slice(-1)[0] ?? "{}");
    } catch {
      /* unparseable: fall through and let the probe decide */
    }
    if (verdict.verdict === "ADS_REQUIRED") {
      finish(
        "infra_error",
        "provider_blocked: FREEPI_ADS_REQUIRED — the provider requires the FreePi bar to be in view. This is a wait-for-human condition, not a measurement: open the session with the FreePi bar showing, then re-run. No task work was attempted.",
      );
      return;
    }
  }

  const runTurn = async (prompt: string, label: string) => {
    const tracePath = path.join(runDir, `${label}.ndjson`);
    writeFileSync(tracePath, "");
    const res = await streamStamped(
      dshBin,
      [
        "--profile",
        "headless",
        "--json",
        "--permission-mode",
        "workspace-write",
        "--add-dir",
        workDir,
        prompt,
      ],
      {
        cwd: workDir,
        env,
        timeoutMs: Math.max(120_000, task.budget.max_wall_s * 1000),
      },
      (line, atMs) => {
        let stamped = line;
        try {
          const obj = JSON.parse(line) as Record<string, unknown>;
          obj._t_ms = atMs;
          stamped = JSON.stringify(obj);
        } catch {
          stamped = JSON.stringify({
            type: "unparsed",
            raw: line,
            _t_ms: atMs,
          });
        }
        appendFileSync(tracePath, stamped + "\n");
      },
    );
    return { tracePath, res };
  };

  const probe = await runTurn(probePrompt, "probe");
  {
    const events = readTrace(probe.tracePath);
    const s = summarize(events);
    if (spec.bbMcp) {
      // C/D/E must have CALLED a bb tool and got a non-error answer.
      // AT LEAST ONE SUCCESSFUL ANSWER, not "zero errors".
      //
      // The probe's job is to prove the server LOADED and ANSWERS. Requiring zero refusals
      // conflates that with "the agent never made a bad call" -- and measured, an agent that
      // passed an unsupported regex to `bb_search` produced one error alongside four good
      // answers, and the run was thrown away as "the server did not load". Five calls, four of
      // them answered from real index data, is conclusive proof the server is up.
      //
      // Refusals are still RECORDED (bb.refusals in the record) because a tool surface that
      // errors on ordinary input is worth seeing -- but it is not the same defect as a dead
      // server, and the two must not share a verdict.
      // WHAT THE PROBE ASKED, RECORDED BEFORE ANY VERDICT.
      //
      // Measured gap: the probe's own symbol was written to the record only AFTER the liveness
      // verdict, so a run whose probe died (FREEPI_ADS_REQUIRED is the common case) carried no
      // record of which symbol it had asked for -- and "we cannot tell what this probe asked" is
      // exactly the state that let the `subtotal` defect hide for four waves. Every bb-mounted
      // record now names its symbol and its match count, whatever verdict follows.
      const enforceProbe = record.arm_enforcement as Record<string, unknown>;
      enforceProbe.probe_symbol = PROBE_SYMBOL;
      enforceProbe.probe_matches = probeMatchCount(probe.tracePath);
      const answered = s.bbCallCount - s.bbRefusals;
      const ok = answered > 0;
      if (!ok) {
        // DISTINGUISH A DEAD PROVIDER FROM A DEAD MCP SERVER.
        //
        // Both produce "0 bb calls", and the message used to assert the server was at fault.
        // Measured: a probe turn that died on FREEPI_ADS_REQUIRED -- the provider refusing the
        // session before any MCP tool could run -- was reported as "the server did not load",
        // which sends a reader to debug the wrong component entirely, and would invite someone
        // to "fix" a healthy MCP server.
        const cause =
          s.finalReason !== null && s.finalReason !== "completed"
            ? `the PROBE TURN ITSELF did not complete (reason "${s.finalReason}"${providerNote(s)}), so no tool call could happen. This is NOT evidence about the MCP server.`
            : `the server did not load, so this run would measure an agent WITHOUT the tools`;
        finish(
          "invalid",
          `probe: arm ${a.arm} made ${s.bbCallCount} bb call(s) and NONE of them produced an answer (${s.bbRefusals} refusal(s)) — ${cause}`,
        );
        return;
      }
      // A PROBE THAT FINDS NOTHING IS NOT A PASSING PROBE.
      //
      // The liveness check above only requires a refusal-free answer, because a dead server and a
      // bad query both produce zero matches and the two used to be conflated. But "answers with
      // nothing" is its own defect: measured in a live probe trace, an agent given the symbol
      // `subtotal` (which exists in no benchmark repo) received "no results" FIVE times
      // immediately before the task, improvised five more searches (`Subtotal`, `ub.?tot`, …),
      // and only then found the repository's real symbol. That sequence hands the agent a reason
      // to reach for bash, in the same session, seconds before the measurement begins.
      //
      // So the run is INVALID when the probe symbol yields no match. The symbol comes from the task
      // or the project (`probe_symbol`), and a wrong symbol must fail loudly here rather than
      // quietly depress adoption in every arm C run. Arm E is exempt by design: the placebo
      // rewrites the argument, so zero matches IS the expected placebo result.
      const probeMatches = probeMatchCount(probe.tracePath);
      if (!spec.placebo && probeMatches === 0) {
        finish(
          "invalid",
          `probe: the symbol "${PROBE_SYMBOL}" returned 0 matches, so this run would teach the agent that bb finds nothing one turn before the task. Set probe_symbol on the task or project.json to a symbol this repository contains.`,
        );
        return;
      }
      if (spec.placebo) {
        // The placebo must actually have removed the answer.
        const traceText = readFileSync(probe.tracePath, "utf8");
        if (
          traceText.includes(`"${PROBE_SYMBOL}"`) &&
          /subtotal/.test(traceText)
        ) {
          // The probe prompt itself mentions the symbol, so look only at tool RESULTS.
          const found = s.toolCalls.some((c) =>
            (c.result?.result ?? "").includes(PROBE_SYMBOL),
          );
          if (found) {
            finish(
              "invalid",
              `placebo: arm E returned a result for "${PROBE_SYMBOL}", so the argument rewrite did not take effect. This arm is arm C wearing an E label and would fake a content effect.`,
            );
            return;
          }
        }
        (record.arm_enforcement as Record<string, unknown>).placebo_injected =
          true;
      }
    } else {
      // A/B must have touched no bb tool.
      if (s.bbCallCount > 0) {
        finish(
          "invalid",
          `probe: arm ${a.arm} is a no-bb arm but called ${s.bbCallCount} bb tool(s)`,
        );
        return;
      }
    }
  }

  if (a.probeOnly) {
    finish("valid", null);
    console.log(`probe ok: arm ${a.arm} (bb mounted=${spec.bbMcp})`);
    return;
  }

  // ── 5. the measured turn ────────────────────────────────────────────────────
  const measured = await runTurn(promptBody, "trace");
  const events = readTrace(measured.tracePath);
  const s = summarize(events);

  // ── 6. evidence ─────────────────────────────────────────────────────────────
  // The submission is whatever the agent left in the tree: diff against the pin.
  // `git diff --no-index` accepts NO pathspec (verified: it rejects a `:(exclude)` argument
  // with a usage error), so exclusion must happen by only giving it clean trees. Without
  // this, the workspace's installed `node_modules` read as 611 added files and every run
  // looked like it had rewritten the repository.
  const subDir = path.join(runDir, ".submission-tree");
  rmSync(subDir, { recursive: true, force: true });
  cpSync(workDir, subDir, {
    recursive: true,
    filter: (src) =>
      !src.includes(`${path.sep}node_modules`) &&
      !src.includes(`${path.sep}.git`),
  });
  // RELATIVE paths, run from the run directory. With absolute paths the patch header embeds
  // the operator's home directory and the run id, which makes the artifact unreadable and
  // breaks path normalisation. Relative also means grade.ts can strip a fixed prefix.
  const diff = await exec(
    "git",
    [
      "--no-pager",
      "diff",
      "--no-index",
      "--no-color",
      "--",
      "pristine",
      ".submission-tree",
    ],
    {
      cwd: runDir,
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } as Record<
        string,
        string
      >,
      timeoutMs: 120_000,
    },
  );
  const patchPath = path.join(runDir, "submission.patch");
  writeFileSync(patchPath, diff.stdout);
  rmSync(subDir, { recursive: true, force: true });
  const filesChanged = new Set<string>();
  let linesAdded = 0;
  let linesRemoved = 0;
  for (const line of diff.stdout.split("\n")) {
    if (line.startsWith("+++ b/") || line.startsWith("+++ ")) {
      const f = line.replace(/^\+\+\+ (b\/)?/, "").replace(/\t.*$/, "");
      if (f && f !== "/dev/null") filesChanged.add(f);
    } else if (line.startsWith("+") && !line.startsWith("+++")) linesAdded++;
    else if (line.startsWith("-") && !line.startsWith("---")) linesRemoved++;
  }

  // bb-leak scan: a no-bb arm that reached the CLI (by any path) is invalid.
  const enforcement = record.arm_enforcement as Record<string, unknown>;
  const absBb = profile.shadowedBb ? path.resolve(profile.shadowedBb) : null;
  let bbCliInvocations = 0;
  let absInvocations = 0;
  if (!spec.bbMcp) {
    for (const c of s.toolCalls) {
      const text = JSON.stringify(c.input ?? "");
      if (
        /(^|[\s"'=;&|(])bb\s+(mcp|index|tool|setup|health|stats|status|search|ask|--version|-v)\b/.test(
          text,
        )
      )
        bbCliInvocations++;
      if (absBb && text.includes(absBb)) absInvocations++;
    }
  }
  enforcement.bb_cli_invocations = bbCliInvocations;
  enforcement.absolute_path_invocations = absInvocations;

  const bbUsage = record.bb_usage as Record<string, unknown>;
  bbUsage.calls = s.bbCallCount;
  bbUsage.by_tool = s.toolCounts;
  bbUsage.refusals = s.bbRefusals;
  bbUsage.fallback_answers = s.bbFallbackAnswers;
  bbUsage.fallback_rate =
    s.bbCallCount > 0
      ? Math.round((s.bbFallbackAnswers / s.bbCallCount) * 1000) / 1000
      : 0;

  const cost = record.cost as Record<string, unknown>;
  cost.wall_s = Math.round(measured.res.ms / 100) / 10;
  cost.tool_calls = s.toolCalls.length;
  // Per-tool wall time, derived from call->result arrival deltas. This field existed and was
  // ALWAYS ZERO because nothing assigned it; the data was in the trace all along (measured:
  // 98 calls, median 39 ms, max 42.8 s). Arrival deltas are an UPPER BOUND, same caveat as
  // every other ms figure here.
  const callAt = new Map<string, number>();
  for (const c of s.toolCalls)
    if (c.atMs !== null) callAt.set(c.callId, c.atMs);
  const resultAt = new Map<string, number>();
  for (const e of events) {
    if (
      e.type === "tool_result" &&
      typeof e.callId === "string" &&
      typeof e._t_ms === "number"
    ) {
      resultAt.set(e.callId, e._t_ms);
    }
  }
  const durations: number[] = [];
  const perTool: Record<string, number[]> = {};
  for (const c of s.toolCalls) {
    const a = callAt.get(c.callId);
    const b = resultAt.get(c.callId);
    if (a === undefined || b === undefined || b < a) continue;
    const d = b - a;
    durations.push(d);
    (perTool[c.tool] ??= []).push(d);
  }
  const med = (xs: number[]): number => {
    if (xs.length === 0) return 0;
    const q = [...xs].sort((x, y) => x - y);
    const m = Math.floor(q.length / 2);
    return q.length % 2 ? q[m] : Math.round((q[m - 1] + q[m]) / 2);
  };
  cost.tool_call_ms = durations.reduce((x, y) => x + y, 0);
  cost.tool_ms_median = med(durations);
  cost.tool_ms_max = durations.length ? Math.max(...durations) : 0;
  cost.tool_ms_by_tool = Object.fromEntries(
    Object.entries(perTool).map(([k, v]) => [
      k,
      { calls: v.length, median: med(v), max: Math.max(...v) },
    ]),
  );
  cost.tool_call_bytes = s.toolResultBytes;

  // DISCOVERY TAX. Tokens are the primary measure (the trace has no harness timestamps);
  // ms is an arrival-time UPPER BOUND used only for ordering. Nulls are explicit about
  // WHICH part was unmeasurable -- "unknown" must never read as zero.
  const tax = discoveryTax(events, task.golden?.files ?? task.expected_files ?? []);
  const totals = tokenTotals(events);
  const disc = record.discovery as Record<string, unknown>;
  disc.static_prefix_tokens = tax.staticPrefixTokens;
  disc.tokens_before_first_edit = tax.tokensBeforeFirstEdit;
  disc.tokens_before_first_edit_complete = tax.complete;
  disc.first_edit_step = tax.firstGoldenEditStep;
  disc.first_edit_ms = tax.firstGoldenEditMs;
  disc.measured_on = "tokens-primary; ms is runner-arrival (upper bound)";
  // The mechanism split. See lib/trace.ts exposureOf and PRIOR-WORK.md 1.4.
  const exp = exposureOf(events, task.golden?.files ?? task.expected_files ?? []);
  disc.exposed = exp.exposed;
  disc.exposed_at_step = exp.exposedAtStep;
  disc.exposed_at_ms = exp.exposedAtMs;
  disc.exposed_by_tool = exp.byTool;
  disc.edited_golden = exp.editedGolden;
  disc.conversion = exp.conversion;
  (record.cost as Record<string, unknown>).tokens_in = totals.input ?? 0;
  (record.cost as Record<string, unknown>).tokens_out = totals.output ?? 0;
  (record.cost as Record<string, unknown>).tokens_cached =
    totals.cacheRead ?? 0;
  (record.cost as Record<string, unknown>).usage_complete = totals.complete;

  const sub = record.submission as Record<string, unknown>;
  sub.diff_path = path.relative(runDir, patchPath);
  sub.files_changed = filesChanged.size;
  sub.lines_added = linesAdded;
  sub.lines_removed = linesRemoved;

  // ── invalidity gates, in the order they must be checked ─────────────────────
  if (measured.res.timedOut) {
    finish("invalid", "budget: wall clock exceeded");
    return;
  }
  // The harness reports WHY a turn ended and the runner used to ignore it, so a crashed or
  // aborted turn was recorded as `valid` and scored as a failure of the ARM rather than of
  // the infrastructure. Only `completed` is a valid measurement.

/**
 * Name a KNOWN provider failure so the record says what to do about it.
 *
 * Measured: a wave launched at concurrency 2 failed every cell in ~7s with
 * `FREEPI_ADS_REQUIRED` ("Open this session in the DeepSeek Harness window with the FreePi bar
 * showing, then retry") while the identical profile, run alone, answered normally. That is a
 * TRANSIENT provider/session condition, not a property of the arm -- and a run record that says
 * only "turn ended with error" invites a reader to conclude the arm is bad.
 *
 * These are still `infra_error` (not scored), but they are labelled retryable, because the
 * correct response to a retryable failure is to retry it, never to record it as a result.
 */
function providerNote(s: { finalReason: string | null; providerError?: string | null }): string {
  const code = s.providerError ?? "";
  if (/FREEPI_ADS_REQUIRED/i.test(code)) {
    return " -- RETRYABLE: the provider requires an interactive FreePi session (FREEPI_ADS_REQUIRED). Seen when several arms run at once; a single run of the same profile succeeds. Retry at lower concurrency rather than counting this against the arm."
  }
  if (/rate.?limit|429/i.test(code)) {
    return " -- RETRYABLE: provider rate limit. Lower --jobs and retry."
  }
  return code.length > 0 ? ` (provider error: ${code.slice(0, 200)})` : ""
}

  // ── BENCHMARK-CONTAMINATION GATE ────────────────────────────────────────────
  //
  // An agent that reaches the harness's own files is not solving the task. This is checked
  // from the trace, not from where the workspace happens to be, because location isolation is
  // a mitigation and this is the measurement: if a tool call mentions the golden patch, the
  // task file, the prompt, or the wave directory, the run is VOID.
  //
  // Measured in the first wave: 11 of 17 valid runs read `golden/<id>.patch` -- the answer
  // key -- and every one scored 1.0. The number was real, the measurement was not, and only
  // reading the traces revealed it.
  {
    const CONTAMINATING =
      /golden\/t\d-[a-z0-9-]+\.(tests\.)?patch|tasks\/t\d-[a-z0-9-]+\.json|\/prompt\.txt|benchmarks\/\.work|check-golden/;
    const touched: string[] = [];
    for (const c of s.toolCalls) {
      const payload = JSON.stringify(c.input ?? "");
      if (CONTAMINATING.test(payload)) touched.push(payload.slice(0, 140));
    }
    if (touched.length > 0) {
      finish(
        "invalid",
        `benchmark-contamination: the agent touched the harness's own files (${touched.length} call(s)); first: ${touched[0]}. The workspace must be outside the checkout and no run may read its own golden patch.`,
      );
      return;
    }
  }
  if (s.finalReason !== null && s.finalReason !== "completed") {
    finish(
      "infra_error",
      `turn ended with reason "${s.finalReason}" (not completed); this is not a measurement of the arm${providerNote(s)}`,
    );
    return;
  }
  if (s.finalReason === null) {
    finish(
      "infra_error",
      "no terminal final event in the trace; the run did not finish",
    );
    return;
  }
  if (!spec.bbMcp && (bbCliInvocations > 0 || absInvocations > 0)) {
    finish(
      "invalid",
      `bb-leak: arm ${a.arm} invoked the bb CLI ${bbCliInvocations} time(s) (${absInvocations} by absolute path); the control arm was not a control`,
    );
    return;
  }
  if (s.suspiciousCalls.length > 0) {
    finish(
      "invalid",
      `network/install: ${s.suspiciousCalls
        .map((c) => c.why)
        .join("; ")
        .slice(0, 300)}`,
    );
    return;
  }
  if (
    a.embeddingArm === "C2" &&
    spec.bbMcp &&
    s.bbCallCount > 0 &&
    s.bbFallbackAnswers > 0
  ) {
    finish(
      "invalid",
      `embedding: ${s.bbFallbackAnswers} bb answer(s) declared a lexical/keyword fallback; a C2 run must measure the semantic path`,
    );
    return;
  }

  // ── evidence block + checksums ──────────────────────────────────────────────
  const traceText = readFileSync(measured.tracePath, "utf8");
  const sessionDir = path.join(profile.home, "sessions");
  let sessionPath: string | null = null;
  if (existsSync(sessionDir)) {
    for (const slug of readdirSync(sessionDir)) {
      const sd = path.join(sessionDir, slug);
      if (!statSync(sd).isDirectory()) continue;
      for (const id of readdirSync(sd)) {
        const f = path.join(sd, id, "session.v4.jsonl.zstd");
        if (existsSync(f)) sessionPath = f;
      }
    }
  }
  // The harness's independent session record is COPIED into the run directory. Leaving it
  // in the disposable DSH home would make the evidence path point at a directory that is
  // wiped between waves -- a citation that resolves today and 404s tomorrow is not
  // evidence.
  let sessionRel: string | null = null;
  if (sessionPath) {
    const dest = path.join(runDir, "session.v4.jsonl.zstd");
    cpSync(sessionPath, dest);
    sessionRel = "session.v4.jsonl.zstd";
  }
  const files: Record<string, string> = {
    [path.basename(measured.tracePath)]: sha256(traceText),
    "submission.patch": sha256(diff.stdout),
  };
  if (sessionRel)
    files["session.v4.jsonl.zstd"] = sha256(
      readFileSync(path.join(runDir, sessionRel)),
    );
  // PUBLISH GUARD. The trace is written by a process that had the operator's DSH home on
  // DSH_HOME, so it can contain a credential a tool result echoed. If it does, this run
  // REFUSES to publish -- it is not sanitised, because an edited trace is no longer the
  // trace of what happened. Path normalisation is separate and recorded.
  const scrubbed = scrubFile(measured.tracePath, {
    workspace: workDir,
    write: false,
  });
  if (!scrubbed.ok) {
    finish(
      "invalid",
      `secret: evidence contains ${scrubbed.findings
        .map((f) => `${f.kind} at ${f.where}`)
        .join("; ")
        .slice(0, 300)}; refusing to publish a trace with a credential`,
    );
    return;
  }
  if (scrubbed.normalised.length > 0) {
    writeFileSync(measured.tracePath, scrubbed.text);
  }
  const finalTrace = readFileSync(measured.tracePath, "utf8");
  record.evidence = {
    trace_path: path.relative(runDir, measured.tracePath),
    session_path: sessionRel,
    trace_lines: finalTrace.split("\n").filter((l) => l.trim()).length,
    trace_sha256: sha256(finalTrace),
    session_sha256: sessionRel
      ? sha256(readFileSync(path.join(runDir, sessionRel)))
      : null,
    scrubbed: true,
    scrape_findings: scrubbed.normalised.map(
      (n) => `normalised ${n.from} -> ${n.to}`,
    ),
  };
  writeFileSync(
    path.join(runDir, "checksums.txt"),
    Object.entries(files)
      .map(([f, h]) => `${h}  ${f}`)
      .join("\n") + "\n",
  );

  finish("valid", null);
  if (!a.keepWork) rmSync(workDir, { recursive: true, force: true });
  console.log(
    `valid: ${runId}  status=valid tokens_in=${cost.tokens_in} tools=${cost.tool_calls} changed=${filesChanged.size}`,
  );
}

// A MODULE, not just a script: selftest imports `probeMatchCount` to prove the probe gate can
// tell "bb answered with content" from "bb answered with nothing" without paying for a run.
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e: unknown) => {
    console.error(`run-arm: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
