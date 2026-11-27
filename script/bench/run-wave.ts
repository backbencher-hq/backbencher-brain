#!/usr/bin/env node
// script/bench/run-wave.ts — run one wave: every task x every arm, grading and verifying.
//
// WHY THIS EXISTS AS A SCRIPT. Running a wave by hand means five commands per cell and a
// per-cell chance of forgetting to grade or verify. The failure mode is silent: a run that
// was never graded looks identical to a run that scored zero, and a record that was never
// verified looks identical to one that is consistent. This makes the sequence mandatory.
//
// CONCURRENCY. `--jobs N` runs N (task, arm) cells at once. DESIGN.md 12.1: compute fans
// out, the instrument converges -- each cell is independent (own workspace, own DSH home,
// own bb index), so they can share the machine. Index builds are the memory peak (measured
// ~278 MB with the local embedder), so the cap defaults to 4 on a 15 GB box rather than to
// the core count: swap pressure was what hung this machine once already.
//
// USAGE
//   run-wave.ts --tasks <glob-dir-or-file> --arms A,B,C,D,E --wave W1 [--jobs 4] [--reps 1]
//               [--project <project.json>] [--embedding-arm C0] [--dry]

import { readdirSync, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const TSX = path.join(REPO_ROOT, "node_modules", ".bin", "tsx");

interface Args {
  tasks: string[];
  arms: string[];
  wave: string;
  jobs: number;
  reps: number;
  project: string | null;
  embeddingArm: string;
  dry: boolean;
}

function parseArgs(argv: string[]): Args {
  const get = (name: string, fallback: string | null = null): string | null => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? (argv[i + 1] ?? fallback) : fallback;
  };
  // A REPEATED --tasks MUST NOT BE SILENTLY DISCARDED.
  //
  // MEASURED: `--tasks a.json --tasks b.json` ran ONE cell. `argv.indexOf` finds only the FIRST
  // flag, so the second value was read as `--tasks`'s argument... and the first was ignored --
  // either way the wave ran a different workload than the command line said, then reported
  // success. A run that quietly does less work than asked is the same defect class as a gate
  // that cannot see a leaked curl: it produces a confident number about the wrong thing.
  //
  // A DIRECTORY or a single file is the supported form; several paths belong in one directory.
  const taskFlags = argv.filter((a) => a === "--tasks").length;
  if (taskFlags > 1)
    throw new Error(
      `run-wave: --tasks was given ${taskFlags} times. It takes ONE path (a directory of *.json, or a single task file); repeating it silently discards all but one. Put the tasks in one directory, or run separate waves.`,
    );
  const taskArg = get("tasks");
  if (!taskArg) throw new Error("run-wave: --tasks is required");
  const resolved = path.resolve(REPO_ROOT, taskArg);
  // A FILE is one task; a DIRECTORY is every *.json inside it. This must STAT the path:
  // an earlier version ran `readdirSync` on whatever was given, so `--tasks .../t1.json`
  // threw ENOTDIR -- the single-task case, i.e. the most common way to smoke-test a wave.
  if (!existsSync(resolved))
    throw new Error(`run-wave: --tasks path does not exist: ${resolved}`);
  const isDir = statSync(resolved).isDirectory();
  const tasks = isDir
    ? readdirSync(resolved)
        .filter((f) => f.endsWith(".json"))
        .map((f) => path.join(resolved, f))
        .sort()
    : [resolved];
  if (tasks.length === 0)
    throw new Error(`run-wave: no task files under ${resolved}`);
  return {
    tasks,
    arms: (get("arms", "A,B,C,D,E") as string)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    wave: get("wave", "W1") as string,
    jobs: Number(get("jobs", "4")),
    reps: Number(get("reps", "1")),
    project: get("project"),
    embeddingArm: get("embedding-arm", "C0") as string,
    dry: argv.includes("--dry"),
  };
}

/** Run one child, buffering output. Resolves with the exit code; never rejects. */
function run(
  cmd: string,
  args: string[],
): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: REPO_ROOT, env: process.env });
    let out = "";
    child.stdout.on("data", (b: Buffer) => {
      out += b.toString();
    });
    child.stderr.on("data", (b: Buffer) => {
      out += b.toString();
    });
    child.on("close", (code) => resolve({ code: code ?? 1, out }));
    child.on("error", (e) => resolve({ code: 1, out: String(e) }));
  });
}

async function main(): Promise<void> {
  const a = parseArgs(process.argv.slice(2));
  const waveRoot = path.join(REPO_ROOT, "benchmarks", ".work", a.wave);

  // The project file is needed for grading. A directory of tasks implies its sibling
  // project.json; a bare task file needs --project.
  const projectPath = a.project
    ? path.resolve(REPO_ROOT, a.project)
    : path.join(path.dirname(path.dirname(a.tasks[0])), "project.json");
  if (!existsSync(projectPath)) {
    console.error(
      `run-wave: no project.json at ${path.relative(REPO_ROOT, projectPath)}; pass --project`,
    );
    process.exit(2);
  }
  const project = JSON.parse(readFileSync(projectPath, "utf8")) as {
    id?: string;
  };
  const fixture = a.tasks[0].includes(`${path.sep}fixtures${path.sep}`);

  const cells: { task: string; arm: string; rep: number }[] = [];
  for (const task of a.tasks)
    for (const arm of a.arms)
      for (let r = 1; r <= a.reps; r++) cells.push({ task, arm, rep: r });

  console.log(
    `run-wave: ${a.tasks.length} task(s) x ${a.arms.length} arm(s) x ${a.reps} rep(s) = ${cells.length} cell(s), jobs=${a.jobs}`,
  );
  console.log(
    `  wave=${a.wave} project=${project.id ?? "?"} embedding=${a.embeddingArm}${fixture ? " (fixture)" : ""}`,
  );
  if (a.dry) {
    for (const c of cells)
      console.log(
        `  would run ${path.basename(c.task)} arm=${c.arm} rep=${c.rep}`,
      );
    return;
  }

  let done = 0;
  let stopped = 0;
  let failed = 0;
  let skipped = 0;
  const skippedReasons: string[] = [];
  const queue = [...cells];
  const failures: string[] = [];

  const worker = async (): Promise<void> => {
    for (;;) {
      const cell = queue.shift();
      if (!cell) return;
      const label = `${path.basename(cell.task, ".json")} arm=${cell.arm}`;
      // RESUME: a cell that already has a VALID record is FINISHED and must not be re-run.
      //
      // MEASURED DATA LOSS. Re-invoking a wave to fill in a missing arm re-ran cells that had
      // already succeeded, and when the provider went down mid-run those good records were
      // overwritten with infra_errors (run-arm starts with `rmSync(runDir)`). Two arms that had
      // scored 1 became "provider unreachable" -- the wave destroyed its own evidence.
      //
      // Resuming is the normal way a provider-flaky wave gets finished, so a resume that
      // destroys work makes the flakiness worse rather than merely slower. This skips a cell
      // only when its record says `valid`; invalidated or missing cells are still attempted.
      const expectedId = `${a.wave}-${path.basename(cell.task, ".json")}-arm${cell.arm}-${a.embeddingArm}-r${cell.rep}`;
      const priorRecord = path.join(waveRoot, "runs", expectedId, "run-record.json");
      if (existsSync(priorRecord)) {
        try {
          const prior = JSON.parse(readFileSync(priorRecord, "utf8")) as { status?: string };
          if (prior.status === "valid") {
            done++;
            console.log(`  keep ${label} (already valid) [${done}/${cells.length}]`);
            continue;
          }
        } catch {
          // Unreadable prior record: fall through and re-run it.
        }
      }

      // PREFLIGHT: ask the provider before spending a cell on it.
      //
      // MEASURED COST OF NOT DOING THIS. The diagnosis wave attempted 25 cells while the FreePi
      // window was not in view; 24 came back FREEPI_ADS_REQUIRED at the PROBE step, before any
      // task work happened, and the wave produced no measurement at all. The failure is not
      // random -- it clusters exactly where the owner was away (23 consecutive failures between
      // 01:45 and 03:03, then immediately fine at 03:04). Retrying each cell in turn cannot fix
      // that; only stopping does.
      //
      // So: check once, and if the provider is not ready, STOP THE WAVE with a verdict rather
      // than record a pile of infra_errors a reader has to explain. ADS_REQUIRED is a
      // wait-for-human condition, distinct from a broken provider.
      {
        // The per-arm DSH home is built BY run-arm, so it does not exist yet at this point. Gate
        // against the ARM'S TEMPLATE home instead (the same profile construction run-arm copies),
        // falling back to the session default. Gating a path that is created later produced a
        // spurious NO_PROFILE stop on a perfectly healthy provider.
        // ONLY GATE A HOME THAT CAN ACTUALLY ANSWER. run-arm BUILDS the per-arm home and adds
        // the freepi provider itself, so before the first cell of a fresh wave there is no home
        // that can answer, and `~/.dsh` has no freepi route at all -- gating it produced a
        // spurious MISSING_CREDENTIAL stop on a healthy provider.
        //
        // So: gate an explicit BENCH_GATE_DSH_HOME, or a home a previous attempt already built;
        // otherwise defer to run-arm's own preflight (which sits after profile construction and
        // is where the real answer exists).
        const candidate = process.env.BENCH_GATE_DSH_HOME ?? path.join(waveRoot, "dshhome", `arm-${cell.arm}`);
        const gateHome = existsSync(path.join(candidate, "profiles", "headless")) ? candidate : null;
        if (gateHome === null) {
          // No answerable home yet: run-arm will gate itself. Do not record a verdict here.
        } else {
        const g = spawnSync(
          process.execPath,
          [path.join(REPO_ROOT, "node_modules", ".bin", "tsx"), path.join(HERE, "provider-gate.ts"), "--dsh-home", gateHome, "--json"],
          { encoding: "utf8", timeout: 240_000 },
        );
        const verdict = (() => {
          try {
            return JSON.parse((g.stdout ?? "").trim().split("\n").slice(-1)[0] ?? "{}") as { verdict?: string; code?: string | null; message?: string | null };
          } catch {
            return {} as { verdict?: string; code?: string | null; message?: string | null };
          }
        })();
        if (verdict.verdict === "ADS_REQUIRED") {
          console.error(
            `  STOP ${label}: the provider requires the FreePi bar to be in view.\n` +
              `  Open this session with the FreePi bar above the composer, then re-run this wave;\n` +
              `  completed cells are kept and re-running resumes. Nothing was recorded for this cell.`,
          );
          stopped++;
          break;
        }
        if (verdict.verdict === "BROKEN") {
          console.error(`  STOP ${label}: provider not usable [${verdict.code ?? "unknown"}] ${verdict.message ?? ""}`.slice(0, 300));
          stopped++;
          break;
        }
        }
      }

      const runArgs: string[] = [
        path.join(HERE, "run-arm.ts"),
        "--task",
        cell.task,
        "--arm",
        cell.arm,
        "--embedding-arm",
        a.embeddingArm,
        "--wave",
        a.wave,
        "--rep",
        String(cell.rep),
      ];
      if (fixture) runArgs.push("--fixture");
      let r = await run(TSX, runArgs);
      // RETRY A RETRYABLE PROVIDER FAILURE, ONCE.
      //
      // The FreePi provider intermittently refuses a session with FREEPI_ADS_REQUIRED while the
      // identical profile answers normally moments later. That is a transient condition, and the
      // only correct responses are "retry" or "report it as retryable" -- never "score it as the
      // arm being bad". Measured: a wave at --jobs 2 failed every cell in ~7s this way, then a
      // single run of the same profile succeeded immediately.
      //
      // TRANSPORT BELONGS IN THIS LIST AND WAS MISSING. Measured over one 6-cell wave: all six
      // died with "FreePi could not be reached" and NONE was retried, because the pattern only
      // matched RETRYABLE / FREEPI_ADS_REQUIRED / rate-limit. A dropped connection is the most
      // transient failure there is -- the very next run of the same profile succeeded -- and it
      // was being recorded as a dead cell.
      //
      // Retried with backoff rather than a single fixed wait, because an outage lasts longer
      // than 15s: three attempts at 15s, 45s and 120s. A hard ADS_REQUIRED is still retried only
      // once by the outer gate check, since that condition needs a human and waiting longer
      // inside one cell does not help.
      const TRANSIENT = /RETRYABLE|FREEPI_ADS_REQUIRED|rate.?limit|TRANSPORT|could not be reached|ETIMEDOUT|ECONNRESET/i
      if (TRANSIENT.test(r.out)) {
        const waits = /TRANSPORT|could not be reached|ETIMEDOUT|ECONNRESET/i.test(r.out)
          ? [15_000, 45_000, 120_000]
          : [15_000];
        for (const [i2, wait] of waits.entries()) {
          console.log(`  retry ${label} (transient provider failure, attempt ${i2 + 1}/${waits.length})`);
          await new Promise((res) => setTimeout(res, wait));
          r = await run(TSX, runArgs);
          if (r.code === 0) break;
          if (!TRANSIENT.test(r.out)) break;
        }
      }
      if (r.code !== 0) {
        failed++;
        failures.push(`${label}: run-arm exited ${r.code}`);
        console.error(
          `  FAIL ${label}: ${r.out.split("\n").slice(-2).join(" ").slice(0, 200)}`,
        );
        done++;
        continue;
      }
      // Derive the run id the runner used, then grade and verify it. A cell that is not
      // graded is not a result, so grading failure fails the cell.
      const line = r.out
        .split("\n")
        .find(
          (l) =>
            l.startsWith("valid:") ||
            l.startsWith("invalid:") ||
            l.startsWith("infra_error:"),
        );
      if (!line) {
        failed++;
        failures.push(
          `${label}: no status line (the runner produced no verdict, so it died)`,
        );
        done++;
        continue;
      }
      const runId = line.split(/\s+/)[1];
      // AN INVALID RUN IS A RESULT OF THE WAVE, NOT A FAILURE OF IT.
      //
      // The first real wave counted 13 correctly-invalidated runs as harness failures: two
      // fetched the upstream fix commit with curl (contamination), three crashed, three found
      // the bb server unmounted. Every one is the instrument WORKING. Counting them as
      // failures would pressure a future run into relaxing the invalidity gates, which is the
      // opposite of what they exist for. Counted, named, and skipped for grading.
      if (!line.startsWith("valid:")) {
        skipped++;
        skippedReasons.push(
          `${label}: ${line.replace(/^\S+:\s*/, "").slice(0, 150)}`,
        );
        done++;
        console.log(`  skip ${label} -> ${runId} [${done}/${cells.length}]`);
        continue;
      }
      const runDir = path.join(waveRoot, "runs", runId);
      // PICK THE GRADER BY TRACK. A T1 task is graded by running its test suite; a T3 task is
      // graded as set overlap against the commit's real file list. They are different
      // measurements of different things, so a single grader would silently apply the wrong one
      // -- and for T3 that means trying to run a test suite that does not exist.
      let track = "T1"
      try {
        track = (JSON.parse(readFileSync(cell.task, "utf8")) as { track?: string }).track ?? "T1"
      } catch {
        /* default T1 */
      }
      const isT3 = track.startsWith("T3")
      const g = isT3
        ? await run(TSX, [path.join(HERE, "grade-t3.ts"), runDir, cell.task])
        : await run(TSX, [
            path.join(HERE, "grade.ts"),
            runDir,
            cell.task,
            projectPath,
          ]);
      if (g.code !== 0) {
        failed++;
        failures.push(`${label}: grade exited ${g.code}`);
        console.error(
          `  FAIL grade ${label}: ${g.out.split("\n").slice(-2).join(" ").slice(0, 200)}`,
        );
      }
      const v = await run(TSX, [path.join(HERE, "verify-record.ts"), runDir]);
      if (v.code !== 0) {
        failed++;
        failures.push(`${label}: verify-record failed`);
        console.error(
          `  FAIL verify ${label}: ${v.out
            .split("\n")
            .filter((l) => l.includes("error"))
            .slice(0, 2)
            .join(" ")}`,
        );
      }
      done++;
      const status = line.startsWith("valid:") ? "ok  " : "skip";
      const score = /score=(\d+)/.exec(g.out)?.[1] ?? "?";
      console.log(
        `  ${status} ${label} -> ${runId} score=${score} [${done}/${cells.length}]`,
      );
    }
  };

  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(a.jobs, cells.length)) }, () =>
      worker(),
    ),
  );

  console.log(
    `\nrun-wave: ${done} cell(s), ${failed} failure(s), ${skipped} correctly invalidated` +
      (stopped > 0
        ? `, STOPPED EARLY on ${stopped} cell(s) — the provider was not usable; completed cells are kept and a re-run resumes`
        : ""),
  );
  if (skippedReasons.length > 0) {
    console.log("invalidated (excluded from results, each with its reason):");
    for (const s of skippedReasons) console.log(`  - ${s}`);
  }
  if (failures.length > 0) {
    console.error("failures:");
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }

  // The wave-level gate: every record must be consistent before a report may exist.
  const v = await run(TSX, [
    path.join(HERE, "verify-record.ts"),
    "--wave",
    waveRoot,
  ]);
  process.stdout.write(v.out);
  const rep = await run(TSX, [
    path.join(HERE, "report.ts"),
    waveRoot,
    path.join(waveRoot, "report"),
    path.join(REPO_ROOT, "benchmarks", "manifest.json"),
  ]);
  process.stdout.write(rep.out);
  if (v.code !== 0 || rep.code !== 0) process.exit(1);
}

main().catch((e) => {
  console.error(`run-wave: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(2);
});
