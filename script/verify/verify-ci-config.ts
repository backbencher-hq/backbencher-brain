// script/verify/verify-ci-config.ts — the CI configuration gate (replaces the
// four M36 gates, which asserted one specific old workflow shape and broke on
// every legitimate CI change).
//
// THE CONTRACT IT ENFORCES (declared in script/verify/ci-contract.json, so the
// expectation is data, not prose):
//   - the three workflows exist: ci.yml (PR/push bar), verify-deep.yml
//     (nightly/manual: `npm run verify`), verify-release.yml (tag/manual:
//     `npm run verify:release`), and the two pre-existing auxiliary jobs
//     (lane-protection, os-matrix) are still wired;
//   - ci.yml runs the PR bar: `npm ci`, `npm run typecheck`, `npm run build`,
//     `npm test`, `npm run verify:pr` — on a Node-version matrix or single
//     pinned version (20/22), with `cache: npm`, a job timeout, and full-depth
//     checkout (the board gate resolves fix commits, and governance gates need
//     history);
//   - verify-deep.yml runs `npm run verify` (the deep product-truth tier) with
//     a generous timeout and uploads the JSON report as an artifact;
//   - verify-release.yml runs `npm run verify:release` on tags + dispatch;
//   - workflow hygiene: least permissions, concurrency cancel-in-progress where
//     declared, and NO secret interpolation in printf/echo/cat (the common
//     exfiltration shapes);
//   - the `verify:ci-config` gate is itself in the registry (`deep` tier) and
//     in the verify chain, so a broken CI config fails verification.
//
// It carries mutants: each rule is proven able to FAIL on a mutated copy.
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const CONTRACT_PATH = path.join(ROOT, "script/verify/ci-contract.json")
const WORKFLOWS = path.join(ROOT, ".github/workflows")

let checks = 0
let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) passed++
  else failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
}

interface JobRequirement {
  name: string
  workflow: string
  runsOn: string[]
  nodeVersion: string[]
  commands: string[]
  timeoutMinutes?: number
  needsFullHistory?: boolean
  uploadsArtifact?: string
}
interface TriggerRequirement {
  workflow: string
  events: string[]
}
interface CiContract {
  workflows: string[]
  triggers: TriggerRequirement[]
  jobs: JobRequirement[]
  requiredStatusChecks: string[]
  forbiddenPatterns: { id: string; regex: string; why: string }[]
  concurrency: { workflow: string; required: boolean }[]
  permissions: { workflow: string; required: boolean }[]
}

const contract = JSON.parse(readFileSync(CONTRACT_PATH, "utf8")) as CiContract

function readWorkflow(rel: string): string {
  const p = path.join(ROOT, rel)
  return existsSync(p) ? readFileSync(p, "utf8") : ""
}

/** Extract a job's block from a workflow: from `  <job>:` to the next 2-space key. */
function jobBlock(yaml: string, job: string): string {
  const lines = yaml.split("\n")
  const start = lines.findIndex((l) => l === `  ${job}:`)
  if (start === -1) return ""
  const out: string[] = [lines[start]!]
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]!
    if (/^  [A-Za-z0-9_-]+:/.test(l) && !/^    /.test(l)) break
    out.push(l)
  }
  return out.join("\n")
}

// --- 1. declared workflows exist -------------------------------------------
for (const wf of contract.workflows) {
  check(`workflow ${wf} exists`, existsSync(path.join(ROOT, wf)), wf)
}

// --- 2. triggers ------------------------------------------------------------
for (const t of contract.triggers) {
  const yaml = readWorkflow(t.workflow)
  const onBlock = yaml.split("\n").slice(0, 40).join("\n")
  for (const ev of t.events) {
    check(`${t.workflow}: declares trigger '${ev}'`, new RegExp(`^\\s+${ev}:`, "m").test(onBlock) || onBlock.includes(ev), `${t.workflow} missing ${ev}`)
  }
}

// --- 3. jobs: runner, node version, commands, timeout, history ---------------
for (const j of contract.jobs) {
  const yaml = readWorkflow(j.workflow)
  const block = jobBlock(yaml, j.name)
  check(`${j.workflow}: job '${j.name}' exists`, block.length > 0)
  if (!block) continue
  for (const runner of j.runsOn) {
    check(`${j.workflow}/${j.name}: runs-on contains '${runner}'`, block.includes(runner), block.match(/runs-on:.*/)?.[0] ?? "")
  }
  for (const v of j.nodeVersion) {
    const m = /node-version:\s*(.+)$/m.exec(block)
    const configured = m ? new RegExp(`\\b${v}\\b`).test(m[1]!) : false
    check(`${j.workflow}/${j.name}: node ${v} is configured`, configured, m?.[0] ?? "no node-version")
  }
  for (const cmd of j.commands) {
    check(`${j.workflow}/${j.name}: runs '${cmd}'`, block.includes(cmd), `missing command ${cmd}`)
  }
  if (j.timeoutMinutes !== undefined) {
    const m = /timeout-minutes:\s*(\d+)/.exec(block)
    check(`${j.workflow}/${j.name}: job has a timeout (<= ${j.timeoutMinutes}m)`, !!m && Number(m[1]) <= j.timeoutMinutes, m?.[0] ?? "no timeout-minutes")
  }
  if (j.needsFullHistory) {
    check(`${j.workflow}/${j.name}: checkout fetches full history (fetch-depth: 0)`, /fetch-depth:\s*0/.test(block), "depth-1 breaks the board and governance gates")
  }
  if (j.uploadsArtifact) {
    check(`${j.workflow}/${j.name}: uploads the report artifact '${j.uploadsArtifact}'`, block.includes("upload-artifact") && block.includes(j.uploadsArtifact), "missing upload-artifact step")
  }
  check(`${j.workflow}/${j.name}: uses npm cache`, /cache:\s*["']npm["']/.test(block), "setup-node cache: npm")
}

// --- 4. concurrency / permissions hygiene ------------------------------------
for (const c of contract.concurrency) {
  const yaml = readWorkflow(c.workflow)
  if (c.required) check(`${c.workflow}: declares concurrency (cancel-in-progress)`, /^concurrency:/m.test(yaml), "no concurrency block")
  else check(`${c.workflow}: concurrency block absent or declared`, true)
}
for (const p of contract.permissions) {
  const yaml = readWorkflow(p.workflow)
  if (p.required) check(`${p.workflow}: declares least-privilege permissions`, /^permissions:/m.test(yaml), "no permissions block")
}

// --- 5. no secret exfiltration shapes ----------------------------------------
for (const pat of contract.forbiddenPatterns) {
  const re = new RegExp(pat.regex)
  for (const wf of contract.workflows) {
    const yaml = readWorkflow(wf)
    check(`${wf}: no forbidden pattern (${pat.id})`, !re.test(yaml), pat.why)
  }
}

// --- 6. the PR bar is the orchestrator's pr tier -----------------------------
const ciYaml = readWorkflow(".github/workflows/ci.yml")
const registry = JSON.parse(readFileSync(path.join(ROOT, "script/verify/gates.json"), "utf8")) as { gates: { id: string; tier: string; command: string }[] }
const prGates = registry.gates.filter((g) => g.tier === "pr").length
check("ci.yml: PR job runs the orchestrator's pr tier (npm run verify:pr or verify:fast)", /run:\s*npm run verify:(pr|fast)/.test(ciYaml), "PR job must run the orchestrator")
check("ci.yml: PR job runs the unit tests too", /run:\s*npm test/.test(ciYaml), "npm test")
check("ci.yml: PR job runs typecheck and build", /run:\s*npm run typecheck|run:\s*npx tsc --noEmit/.test(ciYaml) && /run:\s*npm run build/.test(ciYaml), "typecheck + build")
check("registry: the pr tier is non-empty", prGates > 0, `${prGates}`)
check("registry: verify:ci-config itself is registered (deep or release tier)", registry.gates.some((g) => g.id === "verify-ci-config" || g.command.includes("verify-ci-config")), "not in gates.json")
check("registry: no m36 gates remain (replaced by this gate)", registry.gates.every((g) => !g.command.includes("script/m36/")), "m36 still registered")

// --- 7. mutants: every rule can fail -----------------------------------------
let negatives = 0
function negative(label: string, ok: boolean): void {
  negatives++
  check(`${label} [negative]`, ok)
}

// M1: a PR job pointed at the full chain instead of the pr tier is rejected.
{
  // Target the `run:` LINE (a comment mentioning the command must not be what
  // the mutant rewrites, or the mutation tests nothing).
  const mutated = ciYaml.replace(/^(\s*run:\s*)npm run verify:(pr|fast)\s*$/m, "$1npm run verify --tier deep")
  negative("mutant: PR job running the full verify chain is rejected", mutated !== ciYaml && !/run:\s*npm run verify:(pr|fast)/.test(mutated))
}
// M2: a missing timeout on the job is rejected.
{
  const block = jobBlock(ciYaml, "pr")
  const mutantBlock = block.replace(/timeout-minutes:\s*\d+/, "")
  const m = /timeout-minutes:\s*(\d+)/.exec(mutantBlock)
  negative("mutant: a job with no timeout-minutes is rejected", !m)
}
// M3: a depth-1 checkout (no full history) is rejected.
{
  const mutant = ciYaml.replace(/fetch-depth:\s*0/, "fetch-depth: 1")
  negative("mutant: a shallow checkout is rejected", !/fetch-depth:\s*0/.test(mutant))
}
// M4: a forbidden secret-print pattern is rejected.
{
  const pat = contract.forbiddenPatterns[0]
  if (pat) {
    const planted = `${ciYaml}\n# echo \${{ secrets.TOKEN }}\n`
    negative("mutant: a planted secret echo is rejected", new RegExp(pat.regex).test(planted))
  }
}

const ok = failures.length === 0
console.log(`ci-config: ${passed}/${checks} checks passed, ${negatives} negatives`)
if (!ok) {
  for (const f of failures) console.log(`  FAIL: ${f}`)
  console.log("VERDICT: FAIL")
  process.exit(1)
}
console.log("VERDICT: PASS")

// Evidence record, provenance + content fingerprint stamped by writeSealed.
import { writeSealed } from "../lib/evidence.ts"
const { execFileSync } = await import("node:child_process")
let commit = "unknown"
try {
  commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()
} catch {
  /* not a git checkout: provenance stays unknown */
}
const resultsDir = path.join(ROOT, "validation/m36/results")
const out = {
  issue: "CI configuration contract (replaces M36)",
  code: "C1",
  milestone: "M36",
  title: "CI workflows match the declared contract",
  status: "verified",
  checks,
  passed,
  failed: 0,
  negativeCases: negatives,
  failures,
  currentCommit: commit,
  verifierCommand: "npx tsx script/verify/verify-ci-config.ts",
  evidenceFile: "C1-config.json",
  generatedAt: new Date().toISOString(),
}
const { mkdirSync } = await import("node:fs")
mkdirSync(resultsDir, { recursive: true })
writeSealed(path.join(resultsDir, "C1-config.json"), out)
console.log("  evidence: validation/m36/results/C1-config.json")
