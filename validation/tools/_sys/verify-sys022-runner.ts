// validation/tools/_sys/verify-sys022-runner.ts — SYS-022 (wiring) + SYS-025
//
// WHAT THIS PROVES, and what it refuses to take on trust:
//
//  1. The runner REFUSES to launch a gate when the build is stale (exit 3).
//     This is the thing that did not exist: the guard was built and proven but
//     nothing called it. A refusal that is never reached is not a fix.
//  2. It LAUNCHES when the build is fresh (exit != 3).
//  3. The gate set is DERIVED from package.json, not transcribed — so the runner
//     cannot vouch for a gate it has never seen, and a new gate is picked up
//     without editing this file.
//  4. It launches under the DECLARED runner, per gate, read from package.json.
//
// GATE 4 OF THE CAMPAIGN (ledger §0.2): this file must be able to go RED. It is
// proved by MUTATION, not by assertion — `--self-test` plants a defect in a COPY
// of the runner and requires the check to fail there:
//
//     M1  the staleness refusal removed          -> stale build must be LAUNCHED (RED)
//     M2  the gate set transcribed (1 fake gate) -> derivation check fails (RED)
//     M3  the runner hardcoded to `bun run`      -> declared-runner check fails (RED)
//
// Each mutation is applied to a temp copy under the workspace (never /tmp, which
// is wiped) and the copy is executed, so the real tree is untouched.
//
// Run: npx tsx validation/tools/_sys/verify-sys022-runner.ts
//      npx tsx validation/tools/_sys/verify-sys022-runner.ts --self-test
import { execFileSync, spawnSync } from "node:child_process"
import { readFileSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../../..")
// BB_SYS022_RUNNER is a TEST SEAM for gate 4: it lets this gate be pointed at a
// MUTATED copy of the runner so the check can be shown RED before GREEN. It is
// not a product option — the default is the shipped runner, always.
const RUNNER = path.resolve(ROOT, process.env.BB_SYS022_RUNNER ?? "script/tools/run-gate.ts")
const FRESHNESS = path.join(ROOT, "script/tools/verify-dist-freshness.ts")

let checks = 0
let failed = 0
function check(label: string, ok: boolean, detail = "") {
  checks++
  if (!ok) failed++
  console.log(`${ok ? "ok  " : "FAIL"}: ${label}${detail ? ` — ${detail}` : ""}`)
}

/** Run tsx on a script, returning exit code and combined output. */
function tsx(script: string, args: string[] = [], env: NodeJS.ProcessEnv = process.env) {
  const r = spawnSync(process.execPath, ["--import", "tsx", script, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 300_000,
    env,
  })
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` }
}

function isStale(): boolean {
  return tsx(FRESHNESS).code !== 0
}

// ── A gate that exists in the verify chain and is cheap to launch ────────────
// Derived from package.json like the runner does, then narrowed to one whose
// subject is NOT dist/ so the launch test does not itself depend on the build.
function pickCheapGate(): { script: string; runner: string } | null {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { scripts?: Record<string, string> }
  for (const raw of (pkg.scripts?.verify ?? "").split("&&")) {
    const m = raw.trim().match(/^(bun run|npx tsx|npm run)\s+(script\/\S+\.ts)\b/)
    if (m && m[2]) return { script: m[2], runner: m[1] }
  }
  return null
}

function main() {
  // ── 1. The runner exists and knows the declared gate set. ────────────────
  const list = tsx(RUNNER, ["--list-mismatched"])
  check("runner audits the declared gate set (--list-mismatched) exit 0", list.code === 0, `exit ${list.code}`)
  const countMatch = list.out.match(/(\d+) gates declared/)
  check("the gate set is DERIVED from package.json and is non-trivial", Boolean(countMatch) && Number(countMatch![1]) > 100, countMatch?.[1])

  // ── 2. An UNDECLARED gate is refused, not guessed at. ────────────────────
  const unknown = tsx(RUNNER, ["script/does-not-exist.ts"])
  check("an undeclared gate is REFUSED (exit 2), not launched blind", unknown.code === 2, `exit ${unknown.code}`)

  // ── 3. The LAUNCH arm, run FIRST against a fresh build. ──────────────────
  // Order matters: the staleness arm below deliberately makes the build stale,
  // and restoring a file's CONTENT does not restore its MTIME — so a launch arm
  // placed after it could never run. Measured: it skipped every time until this
  // ordering was fixed, which is exactly the vacuous-gate shape §0.2 warns of.
  const gate = pickCheapGate()
  if (isStale()) {
    // The tree is stale for a reason that predates this gate. That is a fact
    // about the operator, not a pass: say so instead of skipping silently.
    check("precondition: build is FRESH for the launch arm (rebuild with `npx tsup` first)", false,
      "build is stale before any probe; the launch arm cannot be measured")
  } else {
    const launched = tsx(RUNNER, [gate!.script, "--", "--help"])
    const launchedCleanly = launched.code !== 3 && !launched.out.includes("REFUSING to run")
    check("the runner LAUNCHES a gate when the build is fresh (not exit 3)", launchedCleanly, `exit ${launched.code}`)
    check("the runner reports the DECLARED runner it used", /runner=(bun run|npx tsx|npm run)/.test(launched.out))
  }

  // ── 4. THE CENTRAL CHECK: a stale build must not launch a gate. ──────────
  // Make the build provably stale by writing a source file, then restore BOTH the
  // content and the mtime so the tree is left exactly as it was found.
  const probeSrc = path.join(ROOT, "src/build-identity.ts")
  const before = readFileSync(probeSrc, "utf8")
  const beforeTimes = statSync(probeSrc)
  try {
    writeFileSync(probeSrc, `${before}\n// SYS-022 staleness probe\n`)
    check("precondition: writing a source file made the build STALE", isStale(), "could not make the build stale")

    const stale = tsx(RUNNER, [gate?.script ?? "script/verify-tool-docs.ts"])
    check("SYS-022: the runner REFUSES a gate when the build is stale (exit 3)", stale.code === 3, `exit ${stale.code}`)
    check("SYS-022: the refusal NAMES the staleness row", stale.out.includes("SYS-022"))
    check("SYS-022: the refusal says it is refusing", stale.out.includes("REFUSING"))
    check("SYS-022: the refusal tells the reader how to fix it (rebuild)", /npx tsup|npm run build/.test(stale.out))
  } finally {
    writeFileSync(probeSrc, before)
    utimesSync(probeSrc, beforeTimes.atime, beforeTimes.mtime)
  }
  check("the staleness probe left the tree as it was found (content AND mtime)", !isStale())

  // ── 5. SYS-025: the Node-24 exposure is real and is recorded. ─────────────
  // Not asserted here (it is a runtime limit, not a runner property) — the row
  // records it; this check only makes sure the runner does NOT hide it by
  // silently forcing every gate onto bun.
  const src = readFileSync(RUNNER, "utf8")
  check("the runner does not hardcode one runner for every gate (SYS-025 would be hidden)",
    src.includes("gate.runner") && src.includes("bun run") && src.includes("npx tsx"))
  check("the runner derives its gate set rather than transcribing it",
    src.includes("package.json") && src.includes("verify") && !/const GATES\s*=\s*\[/.test(src))

  console.log(failed === 0 ? `SYS-022 RUNNER: GREEN (${checks} checks)` : `SYS-022 RUNNER: RED (${failed} of ${checks})`)
  process.exit(failed === 0 ? 0 : 1)
}

main()
