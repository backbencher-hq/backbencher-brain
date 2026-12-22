// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the ONE place a gate gets run from, so the build-freshness
//   precondition (SYS-022) and the declared runner (SYS-025) cannot be skipped.
// WHICH TOOL IT SERVES — systemic (SYS-022, SYS-025), i.e. every gate, not one tool.
// WHERE ITS EVIDENCE LIVES — validation/tools/_sys/SYS-022-EVIDENCE.md
//
// ─────────────────────────────────────────────────────────────────────────────
// WHY A RUNNER, AND WHY THIS RUNNER.
//
// SYS-022 is "39 gates execute a stale dist/ and can pass a planted mutant". It
// happened twice: sec-lead's coverage gate passed a mutant against a stale build,
// and the Lead committed a gate mutant as the fix for the same reason. The guard
// `script/tools/verify-dist-freshness.ts` was built and proven RED/GREEN — but it
// only helps if it is CALLED, and nothing called it. The exposure is a gate run
// STANDALONE, which is exactly how every lane runs its own gates.
//
// The options, and why this one — measured, not preferred:
//
//   (a) a preflight copied into each of the 54 gates that shell out to `bin/bb`.
//       That is 54 edits in files this lane does not own, and 54 chances to get
//       the call order wrong — the argument that made the Lead refuse the
//       65-file edit. Rejected.
//
//   (b) a `bunfig.toml` preload hook. MEASURED AND REJECTED: the preload does
//       NOT fire for `bun run <script>` here (probe
//       validation/tools/_sys/work/preload-probe.ts printed nothing), so it would
//       have been a chokepoint that silently is not one — a gate that cannot fire.
//
//   (c) THIS: one runner that resolves a gate's canonical runner from
//       `package.json`, checks the build is fresh, then spawns the gate. The gate
//       set is DERIVED from the `verify` chain, never transcribed — the defect
//       shape commit b60278ac9 fixed in the docs generator.
//
// THE HONEST LIMIT, stated so nobody reads this as more than it is: a lane that
// still types `bun run script/m13/verify-edit-mask.ts` bypasses this, and nothing
// in a repository can force every shell command through one entry point. What is
// guaranteed is that the campaign's declared path — this runner — cannot run a
// gate against a stale build, and that the runner it launches is the declared one.
//
// USAGE:
//   npx tsx script/tools/run-gate.ts script/m13/verify-edit-mask.ts
//   npx tsx script/tools/run-gate.ts <gate> -- --flag-for-the-gate
//   npx tsx script/tools/run-gate.ts --list-mismatched   # audit only, no build check
//   npx tsx script/tools/run-gate.ts <gate> --no-build-check   # deliberate escape
//
// Exit codes: 0 passed · 1 gate failed · 2 usage / undeclared gate · 3 STALE BUILD
// Exit 3 is the refusal that did not exist before this file.

import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const FRESHNESS = path.join(ROOT, "script/tools/verify-dist-freshness.ts")

const argv = process.argv.slice(2)
const LIST = argv.includes("--list-mismatched")
const NO_CHECK = argv.includes("--no-build-check")
const separator = argv.indexOf("--")
const positional = (separator >= 0 ? argv.slice(0, separator) : argv).filter((a) => !a.startsWith("--"))
const gateScript = positional[0]
const passthrough = separator >= 0 ? argv.slice(separator + 1) : []

interface Gate { script: string; runner: string }

/**
 * The gate set is READ from the `verify` chain, never copied.
 *
 * A hand-written list here would drift the moment a gate is added, and this file
 * would then vouch for a runner for a gate it had never actually seen — which is
 * precisely the defect shape (`b60278ac9`) that put a transcribed mode list in
 * the docs generator and kept advertising four retired modes.
 */
function declaredGates(): Map<string, Gate> {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
    scripts?: Record<string, string>
  }
  const verify = pkg.scripts?.verify ?? ""
  const gates = new Map<string, Gate>()
  for (const raw of verify.split("&&")) {
    const step = raw.trim()
    const match = step.match(/^(bun run|npx tsx|npm run)\s+(script\/\S+\.ts)\b/)
    if (match) gates.set(match[2], { script: match[2], runner: match[1] })
  }
  return gates
}

if (LIST) {
  const gates = declaredGates()
  const node = [...gates.values()].filter((g) => g.runner !== "bun run")
  console.log(`run-gate: ${gates.size} gates declared in package.json "verify"`)
  console.log(`  bun run : ${gates.size - node.length}`)
  console.log(`  npx tsx : ${node.length}   (the Node-24 exposure SYS-025 records)`)
  for (const g of node) console.log(`  ${g.runner} ${g.script}`)
  process.exit(0)
}

if (!gateScript) {
  console.error("run-gate: name a gate — e.g. `npx tsx script/tools/run-gate.ts script/m13/verify-edit-mask.ts`")
  console.error("          audit the declared runner set with `--list-mismatched`")
  process.exit(2)
}

const gates = declaredGates()
const gate = gates.get(gateScript)
if (!gate) {
  console.error(`run-gate: ${gateScript} is not declared in package.json "verify".`)
  console.error("  A gate this runner has not seen cannot be launched through it: the runner it")
  console.error("  would pick would be a guess about a file it has no contract for. Add it to the")
  console.error("  verify chain, or run it directly under whatever runner it documents.")
  process.exit(2)
}

// ── SYS-022: refuse a gate run against a build older than the tree ───────────
// The whole point of this file. A gate that shells out to `bin/bb` has a subject
// that is the LAST BUILD, not the tree under test — a planted mutant can pass
// every check while measuring code that predates it.
if (!NO_CHECK) {
  const fresh = spawnSync(process.execPath, ["--import", "tsx", FRESHNESS], {
    cwd: ROOT,
    stdio: "inherit",
    timeout: 120_000,
  })
  if (fresh.status !== 0) {
    console.error("")
    console.error(`run-gate: REFUSING to run ${gateScript} — the build is STALE (SYS-022).`)
    console.error("  Running it now would test the previous build, not the tree you just edited,")
    console.error("  so a mutant planted in your change could pass every check.")
    console.error("")
    console.error("  Rebuild first:  npx tsup")
    process.exit(3)
  }
}

// ── Launch under the DECLARED runner ────────────────────────────────────────
// SYS-025: some gates hit a V8 Zone OOM under Node-24 + tsx while `bun run` is
// green. That is a real difference, so the runner is read from the declaration
// and reported — never guessed, and never silently substituted for another one.
const [cmd, ...prefix] =
  gate.runner === "bun run" ? ["bun", "run"] : gate.runner === "npx tsx" ? ["npx", "tsx"] : ["npm", "run"]

console.log(`run-gate: ${gate.script}`)
console.log(`run-gate: runner=${gate.runner} (declared in package.json)`)

const child = spawnSync(cmd, [...prefix, gate.script, ...passthrough], {
  cwd: ROOT,
  stdio: "inherit",
  timeout: 30 * 60_000,
  // ── PIN THE DATA DIR, OR A GATE DIES ON THE READ-ONLY HOME ─────────────────
  // 27 m13 gates call `indexProjectParallel` and never set `BB_DATA_DIR`, so they
  // default to `~/.bb` and try to write there. In a sandbox `HOME` is read-only
  // (SYS-018), so they die with `EROFS: mkdir '/home/<user>/.bb/projects/<id>'` and
  // surface as a Bun stack trace — indistinguishable from a real gate failure.
  //
  // Measured: `bun run script/m13/verify-health-integrity.ts` unpinned -> exit 1
  // with that EROFS; the SAME command with BB_DATA_DIR pinned -> 19/19 VERIFIED,
  // exit 0. Two more sampled the same way (verify-edit-atomicity, verify-doc-modes):
  // exit 1 -> exit 0.
  //
  // This is the right chokepoint because every gate goes through here. A caller who
  // deliberately wants another store still wins: an explicit BB_DATA_DIR in the
  // environment is respected, and only an UNSET one is defaulted.
  env: {
    ...process.env,
    BB_DATA_DIR: process.env.BB_DATA_DIR ?? path.join(ROOT, ".bbdata-gate-runner"),
  },
})

if (child.error) {
  console.error(`run-gate: could not launch ${cmd}: ${child.error.message}`)
  process.exit(2)
}
if (child.signal) {
  console.error(`run-gate: ${gate.script} terminated by ${child.signal}`)
  process.exit(1)
}
process.exit(child.status ?? 1)
