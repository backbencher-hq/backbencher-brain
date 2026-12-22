// script/verify/evidence-update.ts — the single evidence writer.
//
// THE DEFECT THIS CLOSES. `npm run verify` ran 386 gates and each gate wrote its
// own evidence record as a side effect. That meant:
//   - a "check" always dirtied the tree, so a clean run could not be told apart
//     from a run that changed the evidence;
//   - evidence drifted one gate at a time, and a gate's record could be written
//     at one commit while its ledger was updated at another, which is exactly
//     the per-commit orthodoxy the closure gates then spent whole runs policing;
//   - nothing enforced that the gate re-ran after its inputs changed.
//
// THE RULE. `npm run verify` is READ-ONLY (the orchestrator's snapshot guard
// fails a run that changes validation/). Evidence is written here, in one pass,
// at one HEAD: run the gates in write mode, project every lane ledger from its
// records, re-seal, and say what moved.
//
//   node script/verify/evidence-update.ts [--tier release|deep] [--only <id,...>]
//                                        [--check] [--skip-gates] [--jobs N]
//
// `--check` runs the pipeline but forbids writes (a report only).
import { spawnSync } from "node:child_process"
import path from "node:path"
import { loadVerifyRegistry, type GateTier } from "../lib/verify-registry.ts"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const args = process.argv.slice(2)
function arg(name: string): string | undefined {
  const i = args.indexOf(name)
  if (i === -1) return undefined
  const next = args[i + 1]
  return next && !next.startsWith("--") ? next : ""
}
const has = (n: string) => args.includes(n)

const check = has("--check")
const skipGates = has("--skip-gates")
const tier = (arg("--tier") ?? "release") as GateTier
const only = arg("--only")?.split(",").map((s) => s.trim()).filter(Boolean)
const jobs = Math.max(1, Number(arg("--jobs") ?? "4"))
const registry = loadVerifyRegistry()

// One writer = the writer runs the gates that write, at ONE commit, with the
// read-only guard lifted (--allow-writes) and no commit in between. The gates
// below are those whose command writes a record under validation/ when run;
// running the release tier covers every writer, and --only narrows it.
const writerGates = registry.gates.filter((g) => {
  if (tier === "pr") return g.tier === "pr"
  return g.tier !== "corpus"
})
const selected = only?.length ? registry.gates.filter((g) => only.includes(g.id) || only.includes(g.command)) : writerGates

console.log(`evidence:update — ${check ? "CHECK ONLY (no writes)" : "writing"} — tier=${tier} gates=${selected.length} jobs=${jobs}`)

let gateFailures = 0
if (!skipGates) {
  // The writer IS the guard's exemption: one orchestrator run with --allow-writes
  // executes the selected gates at this HEAD and writes their records.
  // Stage 1 = behavior gates (pr + deep); stage 2 = bookkeeping (release tier:
  // closure/governance/evidence) so those see the fresh records stage 1 wrote.
  // `--only` runs one stage (the caller named the gates).
  const writeFlag = check ? "" : " --allow-writes"
  const stages: string[] = only?.length
    ? [`--tier ${tier} --only ${only.join(",")} --jobs ${jobs}${writeFlag}`]
    : tier === "pr"
      ? [`--tier pr --exact-tier --jobs ${jobs}${writeFlag}`]
      : [
          `--tier deep --jobs ${jobs}${writeFlag}`,
          `--tier release --exact-tier --jobs ${jobs}${writeFlag}`,
        ]
  for (const stage of stages) {
    const r = spawnSync("bash", ["-c", `npx tsx script/verify/run.ts ${stage}`], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 60 * 60 * 1000,
      stdio: "inherit",
    })
    if (r.status !== 0) {
      gateFailures += 1
      console.log(`evidence:update — writer stage exited ${r.status} (${stage})`)
    }
  }
}

// Lane ledgers are projections of records: m41's sync-ledger handles every
// milestone that has a manifest (it is the generic one), and the lane-owned
// sync-ledgers (m20/m31/m35/m40/m43/m48) run before it for their own ledgers.
if (!check) {
  const syncs = [
    "script/m20/sync-ledger.ts",
    "script/m31/sync-ledger.ts",
    "script/m35/sync-ledger.ts",
    "script/m40/sync-ledger.ts",
    "script/m43/sync-ledger.ts",
    "script/m48/sync-ledger.ts",
    "script/m61/project-lane-ledgers.ts",
  ]
  for (const s of syncs) {
    const r = spawnSync("npx", ["tsx", s], { cwd: ROOT, encoding: "utf8", timeout: 10 * 60 * 1000, stdio: "inherit" })
    console.log(`evidence:update — ${s}: exit ${r.status}`)
  }
  // The generic m41 sync-ledger projects the remaining manifests from records.
  for (const lane of ["m17", "m18", "m19", "m21", "m24", "m25", "m26", "m27", "m28", "m29", "m30", "m32", "m33", "m34", "m41", "m42", "m44", "m55", "m56", "m61", "m62"]) {
    const r = spawnSync("npx", ["tsx", "script/m41/sync-ledger.ts", "--milestone", lane], { cwd: ROOT, encoding: "utf8", timeout: 5 * 60 * 1000 })
    if (r.status !== 0) console.log(`evidence:update — sync ${lane}: exit ${r.status}`)
  }
}

// Seal pass: every sealed record whose content moved gets its envelope refreshed
// through the one registered repair tool; then the seal audit proves the result.
if (!check) {
  const list = spawnSync("bash", ["-c", "grep -rl '\"bbSeal\"' validation --include='*.json'"], { cwd: ROOT, encoding: "utf8" })
  const files = (list.stdout ?? "").split("\n").map((s) => s.trim()).filter(Boolean)
  if (files.length) {
    const r = spawnSync(
      "npx",
      ["tsx", "script/m61/refresh-stale-seals.ts", "--why", "evidence:update re-ran the gates at one HEAD; content values are the gates' own output", ...files],
      { cwd: ROOT, encoding: "utf8", timeout: 10 * 60 * 1000, stdio: ["ignore", "inherit", "inherit"] },
    )
    console.log(`evidence:update — seal refresh: exit ${r.status} (${files.length} sealed record(s) offered)`)
  }
}

const audit = spawnSync("npx", ["tsx", "script/m61/verify-seal-audit.ts"], { cwd: ROOT, encoding: "utf8", timeout: 10 * 60 * 1000 })
const auditOk = audit.status === 0
console.log(`evidence:update — seal audit: ${auditOk ? "PASS" : "FAIL"}`)
if (!auditOk) console.log((audit.stdout ?? "").split("\n").slice(-6).join("\n"))

console.log(`\nevidence:update: ${check ? "check only" : "writes complete"}${gateFailures ? `; ${gateFailures} gate run(s) reported failures` : ""}`)
process.exit(gateFailures || !auditOk ? 1 : 0)
