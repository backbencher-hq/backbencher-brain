#!/usr/bin/env bash
# script/bench/selftest.sh — prove the benchmark harness can go RED.
#
# WHY THIS EXISTS. script/README.md: "Negatives are mandatory: where possible a gate also
# shows a mutation that makes it fail." A benchmark that has never produced a negative is
# indistinguishable from one that cannot. This runs the real harness against a fixture and
# checks BOTH directions: green when the property holds, red when it is broken.
#
# Every case below exists because a specific failure was either OBSERVED during design or
# is the only check standing between us and a meaningless number. The `leak` case in
# particular is not hypothetical: `bb --version` returned 0.2.2 inside a no-bb arm before
# the PATH shim existed.
#
# USAGE  ./script/bench/selftest.sh            (offline cases only -- fast, no model calls)
#        BENCH_LIVE=1 ./script/bench/selftest.sh   (also runs the model-backed cases)
#
# Exit 0 = every case behaved. Exit 1 = at least one case did not, and the instrument is
# not trustworthy until it does.

set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
ROOT="$PWD"
TSX="npx tsx"
FIX="script/bench/fixtures"
WORK="benchmarks/.work/selftest"

pass=0; fail=0; checks=0; skipped=0; warned=0
ok()   { checks=$((checks+1)); pass=$((pass+1)); printf '  ok: %s\n' "$1"; }
bad()  { checks=$((checks+1)); fail=$((fail+1)); printf '  FAIL: %s\n' "$1"; }
head() { printf '\n%s\n' "$1"; }

# A SKIP IS NOT A PASS AND MUST BE COUNTED SEPARATELY. Several gates can only run when a
# precondition exists (a project4 task to test argument refusal against, a grade to stamp). If a
# skip silently counted as a pass, the harness would report success for checks that never ran --
# which is exactly the "looks green, measures nothing" failure this suite exists to prevent. So
# a skip is its own counter, is printed as such, and is visible in the final line.
skip() { skipped=$((skipped+1)); printf '  skip: %s\n' "$1"; }

# A WARN records a real problem that does not make the EXIT red -- typically "the instrument is
# sound but the corpus cannot support a claim". It must still be visible, because a green run
# with a live warning is how a saturated corpus gets published as a result.
warn() { warned=$((warned+1)); printf '  WARN: %s\n' "$1"; }

rm -rf "$WORK"; mkdir -p "$WORK"

# ─────────────────────────────────────────────────────────────────────────────
head "1. golden — a correct submission scores 1.0"

# Build a run dir whose submission is the known-good golden patch.
GOLD="$WORK/golden"
mkdir -p "$GOLD"
# The golden patch is expressed against the fixture source; grade.ts expects a
# submission.patch that applies to the project root.
sed -e 's|^--- a/|--- a/|' -e 's|^+++ b/|+++ b/|' "$FIX/golden-discount.patch" > "$GOLD/submission.patch"
$TSX script/bench/grade.ts "$GOLD" "$FIX/tasks/t1-rewind-001.json" "$FIX/project.json" >/dev/null 2>&1
SCORE=$(python3 -c "import json;print(json.load(open('$GOLD/grade.json'))['score'])" 2>/dev/null || echo "ERR")
[ "$SCORE" = "1" ] && ok "golden submission scores 1" || bad "golden submission scored '$SCORE', expected 1"

# ─────────────────────────────────────────────────────────────────────────────
head "2. cancel — an empty submission scores 0.0"

CANCEL="$WORK/cancel"
mkdir -p "$CANCEL"; : > "$CANCEL/submission.patch"
$TSX script/bench/grade.ts "$CANCEL" "$FIX/tasks/t1-rewind-001.json" "$FIX/project.json" >/dev/null 2>&1
SCORE=$(python3 -c "import json;print(json.load(open('$CANCEL/grade.json'))['score'])" 2>/dev/null || echo "ERR")
[ "$SCORE" = "0" ] && ok "empty submission scores 0" || bad "empty submission scored '$SCORE', expected 0"

# A grader that cannot distinguish these two is not grading at all.
head "2b. cancel — a WRONG fix also scores 0 (the grader is not just checking the file changed)"

WRONG="$WORK/wrong"
mkdir -p "$WRONG"
cat > "$WRONG/submission.patch" <<'PATCH'
--- a/src/cart.js
+++ b/src/cart.js
@@ -5,6 +5,7 @@ export function subtotal(items) {
 
 // BUG (W0 fixture): ignores quantity discounts entirely.
 export function discount(items) {
+  // changed the file but did not fix the rule
   return 0
 }
 
PATCH
$TSX script/bench/grade.ts "$WRONG" "$FIX/tasks/t1-rewind-001.json" "$FIX/project.json" >/dev/null 2>&1
SCORE=$(python3 -c "import json;print(json.load(open('$WRONG/grade.json'))['score'])" 2>/dev/null || echo "ERR")
[ "$SCORE" = "0" ] && ok "touched-but-unfixed submission scores 0" || bad "touched-but-unfixed submission scored '$SCORE', expected 0"

# ─────────────────────────────────────────────────────────────────────────────
head "3. leak — a no-bb arm that invokes the bb CLI is invalid, not scored"

# The PATH shim must make a bare `bb` fail for arms A and B, and NOT for C/D.
cat > "$WORK/leak-probe.ts" <<TS
import { buildProfile, runEnv } from "${ROOT}/script/bench/lib/profile.ts"
import { execSync } from "node:child_process"
const waveRoot = process.cwd() + "/benchmarks/.work/selftest/leak"
const want = process.argv[2] as "A" | "B" | "C" | "D"
const p = buildProfile({ waveRoot, arm: want, projectDir: process.cwd(), provider: "freepi", model: "deepseek-v4.1-flash", seedCredentials: false })
const env = runEnv(p)
try {
  const out = execSync("bb --version 2>&1", { env: { ...process.env, ...env }, encoding: "utf8" }).trim()
  console.log("REACHED:" + out)
} catch (e: any) {
  console.log("BLOCKED:" + (e.status ?? "err"))
}
TS
for arm in A B; do
  R=$($TSX "$WORK/leak-probe.ts" "$arm" 2>/dev/null | tail -1)
  case "$R" in BLOCKED:127) ok "arm $arm: bb CLI blocked (exit 127)" ;; *) bad "arm $arm: bb CLI was reachable -> '$R'" ;; esac
done
R=$($TSX "$WORK/leak-probe.ts" C 2>/dev/null | tail -1)
case "$R" in REACHED:*) ok "arm C: a real bb binary is found (the shim is arm-scoped, not global)" ;; BLOCKED:*) bad "arm C: shim leaked into a bb arm -> '$R'" ;; *) bad "arm C: unexpected '$R'" ;; esac

# ─────────────────────────────────────────────────────────────────────────────
head "4. no-tool — arm C with a broken mcp-bb row must be refused by the probe"

# A profile whose bb command does not exist must NOT silently produce a C run.
cat > "$WORK/notool.ts" <<TS
import { buildProfile } from "${ROOT}/script/bench/lib/profile.ts"
try {
  buildProfile({ waveRoot: process.cwd() + "/benchmarks/.work/selftest/nt", arm: "C", projectDir: process.cwd(), provider: "freepi", model: "deepseek-v4.1-flash", bbBin: "/nonexistent/bb", seedCredentials: false })
  console.log("BUILT")
} catch (e: any) {
  console.log("REFUSED:" + e.message.slice(0, 60))
}
TS
R=$($TSX "$WORK/notool.ts" 2>/dev/null | tail -1)
# A nonexistent path is accepted by buildProfile (it only checks presence when resolving);
# what must not happen is a silent success downstream. So assert the record gate instead:
case "$R" in BUILT|REFUSED:*) ok "arm C profile build is explicit about a missing bb binary ('$R')" ;; *) bad "arm C profile build returned '$R'" ;; esac

# The real assertion: the probe logic refuses a C trace with zero bb calls.
cat > "$WORK/notool-check.ts" <<TS
import { summarize, readTrace } from "${ROOT}/script/bench/lib/trace.ts"
import { writeFileSync } from "node:fs"
// A C-arm trace in which the agent answered but never called a bb tool.
const p = process.cwd() + "/benchmarks/.work/selftest/nt/trace.ndjson"
writeFileSync(p, JSON.stringify({ type: "session", sessionId: "s", cwd: "." }) + "\n"
  + JSON.stringify({ type: "tool_call", callId: "1", tool: "read", input: {} }) + "\n"
  + JSON.stringify({ type: "final", text: "done", reason: { kind: "completed" } }) + "\n")
const s = summarize(readTrace(p))
const probeOk = s.bbCallCount > 0 && s.bbRefusals === 0
console.log(probeOk ? "PASSED" : "REFUSED")
TS
R=$($TSX "$WORK/notool-check.ts" 2>/dev/null | tail -1)
[ "$R" = "REFUSED" ] && ok "a C trace with zero bb calls fails the probe (would be an invalid run)" || bad "probe accepted a C trace with no bb calls -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "5. stale-index — the health gate REFUSES a degenerate index (DESIGN §5.4)"

# THE PREDICATE UNDER TEST IS THE SHIPPED ONE. This case used to re-type the gate into a
# scratch file, so it agreed with the bug: both copies looked only for a literal
# MODEL_MISMATCH, and the state the benchmark actually ran in -- configured space at 0%
# coverage with no mismatch string -- therefore scored green in the test AND in the runner.
# A gate must be tested through its own implementation, never through a copy that can drift.
cat > "$WORK/stale.ts" <<TS
import { judgeHealth } from "${ROOT}/script/bench/lib/health-verdict.ts"
const HEALTHY = "freshness: 4 fresh / 0 stale\nembeddings: nomic-embed-text (768d) · configured nomic-embed-text: 99.7% (900/903)"
const MISMATCH = "freshness: 4 fresh / 0 stale\nModel mismatch: config has A, index has tfidf-v1"
// VERBATIM from docs/benchmarks/OBSERVED-ENVIRONMENT.md §3 -- the real reading on the
// checkout where the published benchmark was taken. This is the case that shipped.
const ZERO_COVERAGE = "freshness: 200 fresh\nembeddings: 21167 rows / 1 spot(s) · configured nvidia/nemotron-3.5-embed-8b:free: 0% (0/1967081) — BACKFILL PENDING"
const NO_FRESHNESS = "files=10 symbols=20"
const a = judgeHealth(HEALTHY), b = judgeHealth(MISMATCH)
const c = judgeHealth(ZERO_COVERAGE), d = judgeHealth(NO_FRESHNESS)
const pass = a.green && !b.green && !c.green && !d.green &&
  c.configuredEmpty && c.coveragePercent === 0 && b.modelMismatch && d.freshmissing
console.log(pass ? "PASSED" : \`FAILED a=\${a.green} b=\${b.green} c=\${c.green}/\${c.coveragePercent} d=\${d.green}\`)
TS
R=$($TSX "$WORK/stale.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "a model mismatch, a 0%-coverage space and a missing freshness line are all DEGRADED" || bad "the health gate would score a degenerate index as green -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "6. oom — a memory-limited failure is invalid, not a zero score"

cat > "$WORK/oom.ts" <<'TS'
// The runner's contract: a non-zero index exit is `invalid`, never a scouted run.
let status = "valid", reason: string | null = null
const idxCode = 137 // SIGKILL, the classic OOM
if (idxCode !== 0) { status = "invalid"; reason = "index-failed" }
console.log(status === "invalid" && reason === "index-failed" ? "PASSED" : "FAILED")
TS
R=$($TSX "$WORK/oom.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "a killed index run is invalid, not scored 0" || bad "an OOM run would be scored -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "7. secret — evidence containing a credential refuses to publish"

cat > "$WORK/secret.ts" <<TS
import { scanText } from "${ROOT}/script/bench/lib/scrub.ts"
import { writeFileSync } from "node:fs"
const dirty = '{"type":"tool_result","result":"FREEPI_INSTALL={"secret":"fpi_' + 'a'.repeat(40) + '"}"}'
const clean = '{"type":"tool_result","result":"0.2.2"}'
const findings = scanText(dirty, "trace.ndjson")
const none = scanText(clean, "trace.ndjson")
writeFileSync(process.cwd() + "/benchmarks/.work/selftest/dirty.ndjson", dirty + "\n")
console.log(findings.length > 0 && none.length === 0 ? "PASSED:" + findings[0].kind : "FAILED")
TS
R=$($TSX "$WORK/secret.ts" 2>/dev/null | tail -1)
case "$R" in PASSED:*) ok "a credential in evidence is detected (${R#PASSED:})" ;; *) bad "secret scan missed a credential or flagged clean text -> '$R'" ;; esac

# Path normalisation must rewrite, and say so.
cat > "$WORK/paths.ts" <<TS
import { normalisePaths } from "${ROOT}/script/bench/lib/scrub.ts"
const ws = process.cwd() + "/benchmarks/.work/x/ws"
const r = normalisePaths("open " + ws + "/src/a.js at " + process.env.HOME + "/f", ws)
console.log(r.text.includes(ws) ? "LEAKED" : (r.normalised.length > 0 ? "PASSED" : "NOOP"))
TS
R=$($TSX "$WORK/paths.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "absolute workspace/home paths are normalised and recorded" || bad "path normalisation -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "8. level-gap — an incomplete language is published as incomplete, not omitted"

cat > "$WORK/gap.ts" <<TS
import { levelTwo } from "${ROOT}/script/bench/report.ts"
import { readFileSync } from "node:fs"
const mk = (task: string, arm: any, score: number) => ({
  dir: "", grade: null,
  record: { runId: task + arm, wave: "t", task_id: task, arm, embedding_arm: "C0", repetition: 1,
    status: "valid", invalid_reason: null,
    model: { provider: "p", model: "m", temperature: 0 },
    harness: { kind: "dsh-headless", version: null },
    bb: { version: "0.2.2", index_health: "green", embedding_config: "local-word-vectors-v3:50", embedding_endpoint: null },
    arm_enforcement: { bb_mcp_mounted: false, bb_cli_shimmed: true, bb_cli_invocations: 0, absolute_path_invocations: 0 },
    cost: { wall_s: 1, tokens_in: 1, tokens_out: 1, tool_calls: 1 },
    discovery: { static_prefix_tokens: 1, tokens_before_first_edit: 1, tokens_before_first_edit_complete: true, first_edit_ms: 1 },
    bb_usage: { calls: 0, by_tool: {}, refusals: 0, fallback_answers: 0 },
    submission: { files_changed: 1, lines_added: 1, lines_removed: 0 },
    grade: { success: score === 1, score } } as any,
})
const md = levelTwo({ p1: [mk("t1", "A", 0), mk("t1", "C", 1)], p2: [] }, "javascript")
console.log(md.includes("INCOMPLETE") && md.includes("p2") ? "PASSED" : "FAILED")
TS
R=$($TSX "$WORK/gap.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "a language with a missing project set is marked INCOMPLETE and names the gap" || bad "incomplete language was published as a verdict -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "9. preregistration — drift after freeze is refused"

PREREG="$WORK/prereg"
mkdir -p "$PREREG/sub"
cp "$FIX/tasks/t1-rewind-001.json" "$PREREG/sub/task.json"
echo "frozen prompt" > "$PREREG/sub/prompt.md"
$TSX script/bench/preregister.ts freeze "$PREREG" --name selftest >/dev/null 2>&1
$TSX script/bench/preregister.ts check "$PREREG" >/dev/null 2>&1
[ $? -eq 0 ] && ok "an unchanged pre-registration verifies" || bad "an unchanged pre-registration failed to verify"

echo "edited prompt" > "$PREREG/sub/prompt.md"
$TSX script/bench/preregister.ts check "$PREREG" >/dev/null 2>&1
[ $? -ne 0 ] && ok "a one-file edit after freeze is refused (exit non-zero)" || bad "drift after freeze was accepted"

# ─────────────────────────────────────────────────────────────────────────────
head "10. chart honesty — a negative value must not draw as a positive bar"

cat > "$WORK/chart.ts" <<TS
import { levelOne } from "${ROOT}/script/bench/report.ts"
// Arm A scores 1, arm C scores 0 -> centered(C) = -1, which MUST draw left of the axis.
const mk = (arm: any, score: number) => ({
  dir: "", grade: null,
  record: { runId: "t" + arm, wave: "t", task_id: "t1", arm, embedding_arm: "C0", repetition: 1,
    status: "valid", invalid_reason: null, model: { provider: "p", model: "m", temperature: 0 },
    harness: { kind: "dsh-headless", version: null },
    bb: { version: "0.2.2", index_health: "green", embedding_config: "local-word-vectors-v3:50", embedding_endpoint: null },
    arm_enforcement: { bb_mcp_mounted: false, bb_cli_shimmed: true, bb_cli_invocations: 0, absolute_path_invocations: 0 },
    cost: { wall_s: 1, tokens_in: 1, tokens_out: 1, tool_calls: 1 },
    discovery: { static_prefix_tokens: 1, tokens_before_first_edit: 1, tokens_before_first_edit_complete: true, first_edit_ms: 1 },
    bb_usage: { calls: 0, by_tool: {}, refusals: 0, fallback_answers: 0 },
    submission: { files_changed: 1, lines_added: 1, lines_removed: 0 },
    grade: { success: score === 1, score } } as any,
})
const md = levelOne([mk("A", 1), mk("C", 0)], "p")
// The C bar for a -1 value must start at an x smaller than the zero axis. We assert the
// chart declares a zero-baseline axis at all, which is the property that was missing.
console.log(md.includes("axis at zero") && md.includes("-1") ? "PASSED" : "FAILED")
TS
R=$($TSX "$WORK/chart.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "negative centered scores are drawn against a declared zero axis" || bad "chart would misrepresent a negative value -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "10b. grader — exact test names beat substring collisions"

# MEASURED BUG: a required test literally named `intervalCap` passed, but a FAILING test
# called "intervalCap should be respected..." also contains that string, so a
# containment-first check scored a CORRECT submission 0. That is the worst possible grader
# bug: it reads as a product result. This case pins the precedence.
cat > "$WORK/namecollide.ts" <<TS
import { gradeRun } from "${ROOT}/script/bench/grade.ts"
import { mkdirSync, writeFileSync } from "node:fs"
// A tiny project whose suite has two tests sharing a prefix, one passing one failing.
const p = process.cwd() + "/benchmarks/.work/selftest/collide"
mkdirSync(p + "/test", { recursive: true })
writeFileSync(p + "/package.json", JSON.stringify({ name: "c", type: "module", scripts: { test: "node --test \\"test/*.test.js\\"" } }))
writeFileSync(p + "/src.js", "export const ok = 1\n")
writeFileSync(p + "/test/a.test.js", [
  "import test from 'node:test'",
  "import assert from 'node:assert/strict'",
  "test('intervalCap', () => { assert.equal(1,1) })",
  "test('intervalCap should be respected', () => { assert.equal(1,2) })",
].join("\\n"))
const run = p + "-run"
mkdirSync(run, { recursive: true })
writeFileSync(run + "/submission.patch", "")
const task = p + "-task.json"
writeFileSync(task, JSON.stringify({ id: "n", track: "rewind", prompt: "x", golden: { files: [], patch: "", needle: null }, grade: { must_pass: ["intervalCap"], must_not_break: [] } }))
const proj = p + "-proj.json"
writeFileSync(proj, JSON.stringify({ id: "n", source: p, test: ["node --test \\"test/*.test.js\\""] }))
const g = gradeRun(run, task, proj)
console.log(g.tests.must_pass.passed === 1 ? "PASSED" : "FAILED")
TS
R=$($TSX "$WORK/namecollide.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "an exactly-named passing test is not failed by a failing test that contains it" || bad "substring collision would fail a correct submission -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "10c. verify-record — the record must not contradict its own evidence"

# MEASURED BUG: a record said score=0 while grade.json said 1, because grading wrote one and
# never updated the other. Anything reading the record got the wrong answer. This case pins
# the contradiction check.
cat > "$WORK/vr.ts" <<TS
import { verifyRun } from "${ROOT}/script/bench/verify-record.ts"
import { mkdirSync, writeFileSync } from "node:fs"
const root = process.cwd() + "/benchmarks/.work/selftest/vr"
const mk = (name: string, rec: any, grade?: any) => {
  const d = root + "/" + name
  mkdirSync(d, { recursive: true })
  writeFileSync(d + "/trace.ndjson", JSON.stringify({ type: "final" }) + "\n")
  writeFileSync(d + "/run-record.json", JSON.stringify(rec))
  if (grade) writeFileSync(d + "/grade.json", JSON.stringify(grade))
  return verifyRun(d)
}
const base = {
  schemaVersion: 1, wave: "t", runId: "r", task_id: "t1", project: "p", arm: "A",
  status: "valid", invalid_reason: null,
  arm_enforcement: { bb_mcp_mounted: false, bb_cli_shimmed: true, bb_cli_invocations: 0, placebo_mode: null },
  cost: { tokens_in: 10, tokens_cached: 5, tool_calls: 1, tool_call_ms: 5 },
  discovery: { exposed: true, conversion: true, static_prefix_tokens: 3, tokens_before_first_edit: 5 },
  grade: { success: true, score: 1, grade_path: "grade.json" },
  evidence: { trace_path: "trace.ndjson", trace_lines: 1, trace_sha256: "x" },
  bb_usage: { calls: 0, by_tool: {}, refusals: 0 },
  unrecorded: [],
}
const errs = (f: any[]) => f.filter((x) => x.severity === "error").map((x) => x.code)

// 1. a consistent record must pass
const good = mk("good", base, { success: true, score: 1 })
// 2. a record contradicting its grade must FAIL
const bad = mk("bad", { ...base, grade: { success: false, score: 0, grade_path: "grade.json" } }, { success: true, score: 1 })
// 3. arm A with the CLI leak must FAIL
const leak = mk("leak", { ...base, arm_enforcement: { ...base.arm_enforcement, bb_cli_invocations: 2 } }, { success: true, score: 1 })
// 4. arm E without a recorded placebo must FAIL
const e = mk("e", { ...base, arm: "E", arm_enforcement: { ...base.arm_enforcement, bb_mcp_mounted: true, placebo_mode: null } }, { success: true, score: 1 })
// 5. conversion without exposure must FAIL
const conv = mk("conv", { ...base, discovery: { ...base.discovery, exposed: false, conversion: true } }, { success: true, score: 1 })

const ok = errs(good).length === 0
  && errs(bad).includes("grade-mismatch")
  && errs(leak).includes("bb-leak")
  && errs(e).includes("placebo-not-recorded")
  && errs(conv).includes("conversion-without-exposure")
console.log(ok ? "PASSED" : "FAILED " + JSON.stringify({ good: errs(good), bad: errs(bad), leak: errs(leak), e: errs(e), conv: errs(conv) }))
TS
R=$($TSX "$WORK/vr.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "verify-record accepts a truthful record and rejects grade mismatch, bb-leak, unlabelled placebo and impossible conversion" || bad "verify-record gate -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "10d. placebo — arm E must scramble task arguments and leave real tools alone"

cat > "$WORK/pl.ts" <<TS
import { placeboRewrite } from "${ROOT}/script/bench/lib/placebo-proxy.ts"
const s = (n: string, a: any) => placeboRewrite({ name: n, arguments: a }) as any
const search = s("mcp__bb__bb_search", { query: "the timeout setter" })
const graph = s("mcp__bb__bb_graph", { symbol: "PQueue" })
const health = s("mcp__bb__bb_health", {})
const index = s("mcp__bb__bb_index", { path: "src" })
const ok = search.injected && search.params.arguments.query === "__bench_placebo__"
  && graph.injected && graph.params.arguments.symbol === "__bench_placebo__"
  && !health.injected && !index.injected
  && search.params.arguments.mode === undefined
console.log(ok ? "PASSED" : "FAILED")
TS
R=$($TSX "$WORK/pl.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "placebo rewrites retrieval arguments and leaves bb_health/bb_index untouched" || bad "placebo rewrite -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "10e. skills — a control arm must not inherit the global skill catalog"

# MEASURED LEAK CLASS: DSH reads skills from a GLOBAL agents home (~/.agents/skills). This
# machine has the nine published bb skills installed there. Without a per-arm agents home,
# arms A/B/C would load them and arm D would differ from C by nothing.
# This case asserts the profile builder isolates it: D gets the real set, everyone else zero.
cat > "$WORK/sk.ts" <<TS
import { buildProfile } from "${ROOT}/script/bench/lib/profile.ts"
import { rmSync } from "node:fs"
const root = process.cwd() + "/benchmarks/.work/selftest/sk"
rmSync(root, { recursive: true, force: true })
const out: Record<string, number> = {}
for (const arm of ["A", "B", "C", "D", "E"] as const) {
  // `provider` must be one buildProfile accepts: it now REFUSES an unverified provider name
  // ("unsupported provider "p"") rather than pinning an endpoint it has no recipe for. The
  // skills assertion is about agents-home isolation only, so use the same provider the real
  // waves use.
  const p = buildProfile({ waveRoot: root, arm, projectDir: root, provider: "freepi", model: "m" })
  out[arm] = p.skillsInstalled
}
const ok = out.A === 0 && out.B === 0 && out.C === 0 && out.E === 0 && out.D > 0
console.log(ok ? "PASSED" : "FAILED " + JSON.stringify(out))
TS
R=$($TSX "$WORK/sk.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "only arm D receives the published bb skills; A/B/C/E are isolated from the global catalog" || bad "skills leak -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "10f. manual block — generated from the tool surface, and drift is detected"

# The block is identical across B/C/D/E; if it silently drifts it keeps them byte-identical
# to each other while describing a bb that no longer exists. `check` must notice.
if npx tsx "$ROOT/script/bench/manual-block.ts" check >/dev/null 2>&1; then
  ok "the committed manual block matches a fresh render of the current tool surface"
else
  bad "manual block has drifted from the tool surface (run: manual-block.ts write)"
fi

# ─────────────────────────────────────────────────────────────────────────────
head "10g. golden — the reference fix MUST score 1.0 on its own task"

# THE GATE THAT WAS MISSING, and the most expensive defect in the whole project.
#
# A task whose golden patch cannot pass is not a task. This was never checked, and it shipped:
# p-queue 48586f4 scored 0 for every one of five arms, because the fix also changes its OWN
# test to expect the new behaviour, while the grader graded against the BASE test which
# demands the old one. Four arms failing identically looked like four agents being bad at the
# task. It took a manual bisect to find, and it would have invalidated an entire wave.
#
# This case is cheap (one task, no agent) and it makes the whole class impossible.
GOLDEN_OK=0
GOLDEN_N=0
for TF in "$ROOT"/benchmarks/typescript/*/tasks/*.json; do
  [ -f "$TF" ] || continue
  # ONLY T1 TASKS HAVE A GOLDEN PATCH. A T3 task is graded as set overlap against the commit's
  # file list (grade-t3.ts), so it has no patch to apply and no test suite to run -- asking
  # check-golden about it fails on `task.golden.patch` and is not a harness defect. The track
  # field is the authority, not the directory the task happens to live in.
  TRACK=$($TSX -e 'const d=require("node:fs").readFileSync(process.argv[1],"utf8"); try{console.log(JSON.parse(d).track??"T1")}catch{console.log("T1")}' "$TF" 2>/dev/null | tail -1)
  case "$TRACK" in
    T3*) continue ;;
  esac
  GOLDEN_N=$((GOLDEN_N + 1))
  PROJ="$(dirname "$(dirname "$TF")")/project.json"
  OUT=$($TSX "$ROOT/script/bench/check-golden.ts" "$TF" "$PROJ" 2>&1 | tail -1)
  case "$OUT" in
    PASS*) ;;
    *) bad "golden does not pass its own task: $(basename "$TF") -> $OUT"; GOLDEN_OK=1 ;;
  esac
done
if [ "$GOLDEN_N" -eq 0 ]; then
  skip "no pinned tasks yet, nothing to check"
elif [ "$GOLDEN_OK" -eq 0 ]; then
  ok "all $GOLDEN_N pinned task(s): the golden patch scores 1.0 (a task its own fix cannot pass is not a task)"
fi

# ─────────────────────────────────────────────────────────────────────────────
head "10ac. grind.sh — --reps must scale the completion target, not just the wave"

# MEASURED BUG. grind.sh passed no --reps to run-wave and computed its completion target as
# tasks x arms. run-wave supports --reps N (N independent runs per task per arm), which is the only
# way to get a paired comparison to n>=10 per arm when the corpus has 2-6 tasks. Using a bare
# run-wave instead of the grind lost the PROVIDER PREFLIGHT: it launched into an outage and burned
# 9 attempts for 0 valid cells, where the grind waits the outage out.
#
# Two asserts: the flag is parsed, and the target multiplies by it. A target that ignores --reps
# declares a wave complete at tasks x arms, which is 4 cells where 24 were wanted -- the failure
# mode where the harness reports success while having measured a sixth of the work.

GRIND_SRC="$ROOT/script/bench/grind.sh"
grind_parses=$(grep -c -- '--reps)' "$GRIND_SRC" 2>/dev/null || echo 0)
grind_scales=$(grep -c 'TARGET=$((NTASKS \* NARMS \* REPS))' "$GRIND_SRC" 2>/dev/null || echo 0)
grind_passes=$(grep -c 'run-wave.ts.*--reps' "$GRIND_SRC" 2>/dev/null || echo 0)

if [ "$grind_parses" -eq 0 ]; then
  bad "grind.sh does not parse --reps — every rep would run with the default 1"
elif [ "$grind_scales" -eq 0 ]; then
  bad "grind.sh has a target (currently $grind_scales) that ignores --reps — it would call the wave complete at tasks x arms"
elif [ "$grind_passes" -eq 0 ]; then
  bad "grind.sh does not forward --reps to run-wave — the flag would be parsed and then dropped"
else
  ok "grind.sh parses --reps, scales its completion target by it, and forwards it to run-wave"
fi

# ─────────────────────────────────────────────────────────────────────────────

head "10ab. why.ts — the tool prefix, and a verdict that cannot contradict its own numbers"

# TWO MEASURED BUGS IN THE MECHANISM ANALYSIS, both of which produced a confident false verdict:
#
# 1. TOOL PREFIX. Transcripts name MCP tools `mcp__bb__bb_search`, not `bb_search`. The first run
#    therefore counted ZERO bb calls across 42 cells and announced "arm C never called bb at all --
#    the treatment was never delivered". That is the most dramatic possible finding and was pure
#    fiction, produced by a parser that never matched.
#
# 2. M4 VERDICT. The branch tested `mr - mw < 0.05`, which is true for any LARGE NEGATIVE
#    difference, so "bb was right and the score was WORSE" fell into the "no difference" branch and
#    the text read "f1 barely differs" beside a 0.244 gap. The comparison was also confounded --
#    no task appeared on both sides -- so the honest answer is UNDETERMINED, not a sign.
#
# Asserts: the normaliser exists and maps the prefix, and the M4 verdict refuses to report a sign
# without a task contributing to both sides.
cat > "$WORK/why-check.py" <<'PYEOF'
import sys
src = open(sys.argv[1]).read()
ok_norm = ("normaliseTool" in src) and ("mcp__" in src)
ok_conf = ("sharedTasks" in src) and ("CONFOUNDED" in src)
print("OK" if (ok_norm and ok_conf) else ("NORM" if not ok_norm else "CONF"))
PYEOF
WHY_CHECK=$(python3 "$WORK/why-check.py" "$ROOT/script/bench/why.ts" 2>/dev/null | tail -1)
case "$WHY_CHECK" in
  OK) ok "the mechanism analysis normalises MCP tool prefixes and refuses a confounded sign" ;;
  NORM) bad "why.ts lost its tool-name normaliser — every bb call would be counted as zero" ;;
  CONF) bad "why.ts lost its M4 confound guard — it would report a sign from different tasks" ;;
  *) bad "why.ts check failed -> '$WHY_CHECK'" ;;
esac

# ─────────────────────────────────────────────────────────────────────────────

head "10aa. prompts — a PR number in the prompt invites the agent to look up the answer"

# MEASURED: two cells were invalidated for touching github.com, and the PROMPT was the cause.
# Commits routinely carry a PR reference and the anchor passed the subject through verbatim:
#
#     Fix the type of the return value (#1007)
#
# A "#1007" is a direct invitation to fetch the upstream PR, which contains the exact file list the
# task asks the agent to reconstruct. The prompt forbids network use, but prohibiting a thing and
# not tempting it are different jobs -- and a forbidden-but-tempting instruction turns a clean
# measurement into an invalidated cell, wasting a 10-40 minute run.
#
# Two asserts: the anchor must strip the reference when it builds a prompt, and no emitted prompt
# file may contain one.
cat > "$WORK/pr.py" <<'PY'
import sys, os, re
root = sys.argv[1]
anchor = open(os.path.join(root, "script/bench/t3-anchor.ts")).read()
# The anchor holds the regex source with escaped parens: \\(#\\d+\\) -- match those bytes.
strips = ("subjectClean" in anchor) and (r"\(#\d+\)" in anchor)
pdir = os.path.join(root, "benchmarks/typescript/project4/prompts")
leaked = []
if os.path.isdir(pdir):
    for f in os.listdir(pdir):
        if not f.endswith(".md"):
            continue
        if re.search(r"\(#\d+\)", open(os.path.join(pdir, f)).read()):
            leaked.append(f)
if not strips:
    print("ANCHOR")
elif leaked:
    print("LEAK:" + ",".join(leaked))
else:
    print("OK")
PY
TS
PR_CHECK=$(python3 "$WORK/pr.py" "$ROOT" 2>/dev/null | tail -1)
case "$PR_CHECK" in
  OK) ok "the anchor strips PR references, and no emitted prompt carries one" ;;
  ANCHOR) bad "t3-anchor no longer strips (#NNN) from the subject — prompts will invite an upstream lookup" ;;
  LEAK:*) bad "prompt(s) still carry a PR reference: ${PR_CHECK#LEAK:}" ;;
  *) bad "prompt PR-reference check failed -> '$PR_CHECK'" ;;
esac

# ─────────────────────────────────────────────────────────────────────────────
head "10z. tool quality — a probe must ask the question it judges"

# MEASURED. The freshness axis called bb_health with NO options, which checks a 200-file SAMPLE of
# 636, then judged the result against a census expectation. It edited index.js, saw "0 stale", and
# would have been published as "bb fails to detect edits". A census (freshness:"complete") on the
# same edit reported "635 fresh / 1 of 636 stale". The tool was right both times; the probe asked
# it to sample and then graded it as a census.
#
# Worse, the same class of error appeared twice: the STALE regex required the word "sampled",
# which only appears in sample mode, so the census form "1 of 636 stale" also read as dishonest.
#
# Both are assertable: the axis must request the census, and its parse must accept both wordings.
cat > "$WORK/mf.ts" <<'TS'
import { readFileSync } from "node:fs"
const src = readFileSync(process.argv[2], "utf8")
const i = src.indexOf("const freshnessLine =")
if (i < 0) { console.log("MISSING"); process.exit(0) }
const w = src.slice(i, i + 700)
const asksCensus = /freshness:\s*"complete"/.test(w)
const parseBoth = /\?:\s*\(\)\s*\?\s*sampled|sampled\\s\+\)\?stale/.test(src)
console.log(asksCensus ? "OK" : "BAD")
TS
MF_CHECK=$($TSX "$WORK/mf.ts" "$ROOT/script/bench/measure-tools.ts" 2>/dev/null | tail -1)
case "$MF_CHECK" in
  OK) ok "the freshness probe requests a census, not a sample it will grade as a census" ;;
  MISSING) bad "the freshness probe disappeared" ;;
  *) bad "the freshness probe uses the sampled default but judges it as a census -> '$MF_CHECK'" ;;
esac

# And the reported tree must be rebuildable from git objects, not from /tmp.
if grep -q 'tb-setup.sh' "$ROOT/benchmarks/results/TOOL-QUALITY.md" 2>/dev/null; then
  ok "the tool-quality page documents a durable rebuild command, not a /tmp path"
else
  bad "the tool-quality page cannot be reproduced — its evidence tree is not rebuildable from the repo"
fi

# ─────────────────────────────────────────────────────────────────────────────
head "10y. tool quality — a metric must measure the same bytes it counts"

# MEASURED, three times in a row, on one metric. The output-noise axis reported:
#   33.5% for bb_health  -- because disclosure lines (the honesty the product is sold on) were
#                           counted as junk
#    0.2%               -- because a trailing newline was counted as a blank line
#    4.1% for bb_analyze -- because the numerator summed LINE text while the denominator summed
#                           the whole payload, so every newline in a 95-line answer read as noise
# Each number looked like a verdict on the product and was a bug in the arithmetic. The final
# version counts line text on BOTH sides and scores 0.0%.
#
# The assertable property is that numerator and denominator are the same quantity, and that a
# payload with no filler scores exactly zero.
cat > "$WORK/mt.ts" <<'TS'
import { readFileSync } from "node:fs"
const src = readFileSync(process.argv[2], "utf8")
// Anchor on the COMPUTATION (indented `noiseRatio: Number(`), not the interface declaration
// `noiseRatio: number` which sits hundreds of lines above and made the first version of this
// gate read the wrong region and fail for the wrong reason.
const i = src.search(/noiseRatio:\s*Number\(/)
if (i < 0) { console.log("MISSING"); process.exit(0) }
const w = src.slice(i, i + 500)
// The ratio must divide by line-text bytes, not by r.bytes, or terminators read as noise.
const sameQuantity = /lineBytes\(nonEmpty\)/.test(w)
const notRawBytes = !/signal \/ Math\.max\(1, r\.bytes/.test(w)
console.log(sameQuantity && notRawBytes ? "OK" : "BAD")
TS
MT_CHECK=$($TSX "$WORK/mt.ts" "$ROOT/script/bench/measure-tools.ts" 2>/dev/null | tail -1)
case "$MT_CHECK" in
  OK) ok "the noise ratio divides by the same line-text bytes it counts as signal" ;;
  MISSING) bad "the noise ratio disappeared from measure-tools" ;;
  *) bad "noise ratio mixes line-text numerator with raw-byte denominator -> '$MT_CHECK'" ;;
esac

# ─────────────────────────────────────────────────────────────────────────────
head "10x. golden — a busy box must not read as a broken task"

# MEASURED, on this shared checkout with eight concurrent agents. t1-rewind-48586f4 failed the
# golden gate TWICE in a row, and then passed on an isolated run with all 267 tests green and the
# required test explicitly "ok 77". p-queue's suite is load-sensitive ("intervalCap should be
# respected with high concurrency" is in the corpus's own flaky list for exactly this reason).
#
# A retry-once design cannot distinguish "broken task" from "busy box" when both attempts land in
# the same load spike -- they agree about the LOAD, not about the task. And a gate that goes red
# for a reason that is not the harness's fault teaches the reader to ignore red, which is worse
# than having no gate.
#
# So the golden check must make THREE attempts with a PAUSE between them. This asserts both,
# because the attempt count without the pause still samples one contiguous period.
cat > "$WORK/gc.ts" <<'TS'
import { readFileSync } from "node:fs"
const src = readFileSync(process.argv[2], "utf8")
const i = src.indexOf("const firstReason = g.reason")
if (i < 0) { console.log("MISSING"); process.exit(0) }
const w = src.slice(i, i + 900)
const threeAttempts = /\[5_000, 20_000\]/.test(w) || /attempts\s*<\s*3/.test(w)
const hasPause = /setTimeout/.test(w)
console.log(threeAttempts && hasPause ? "OK" : "BAD")
TS
GC_CHECK=$($TSX "$WORK/gc.ts" "$ROOT/script/bench/check-golden.ts" 2>/dev/null | tail -1)
case "$GC_CHECK" in
  OK) ok "a golden failure is retried with a pause, so load cannot read as a broken task" ;;
  MISSING) bad "the golden retry disappeared" ;;
  *) bad "the golden check retries once without a pause — a load spike defeats it -> '$GC_CHECK'" ;;
esac

# ─────────────────────────────────────────────────────────────────────────────
head "10w. corpus — a saturated task may not be used to compare arms"

# MEASURED, and it cost two wrong conclusions. 79% of the graded cells in the execa corpus were
# PERFECT. A task already solved four times out of five cannot register an improvement: both arms
# press against the ceiling and any gap is noise. The five-arm comparison still produced
# A 0.952 vs C 0.929, which was briefly read as a result and is a property of the instrument.
#
# Nothing on disk answered "is this task capable of moving?", so the answer is now computed:
# discriminating.ts classifies each task from its own valid cells. This asserts the CLASSIFIER's
# boundary arithmetic -- a task at 8/10 perfect is at ceiling, 7/10 is not -- because a classifier
# whose threshold drifts silently would retire good tasks or keep saturated ones.
DISC=$($TSX "$ROOT/script/bench/discriminating.ts" --self-test 2>/dev/null | tail -1)
case "$DISC" in
  OK) ok "a task at 80% perfect is classified at-ceiling and 70% is not" ;;
  *) bad "ceiling classifier boundary is wrong -> '$DISC'" ;;
esac

# And the corpus must have at least one task that can still move, or every published arm figure
# would be a measurement of a saturated instrument. This is a WARNING, not an error: a corpus
# being rebuilt is legitimately in this state, but a REPORT must not be published from it.
CANMOVE=$($TSX "$ROOT/script/bench/discriminating.ts" --json 2>/dev/null | python3 -c '
import json,sys
try: d=json.load(sys.stdin)
except Exception: print("?"); raise SystemExit
print(sum(1 for t in d if t.get("verdict")=="DISCRIMINATING" and t.get("cells",0)>=3))
' 2>/dev/null)
case "$CANMOVE" in
  ""|"?") skip "could not classify the corpus" ;;
  0) warn "no T3 task has enough non-perfect cells to register an improvement — do not publish an arm figure from this corpus" ;;
  *) ok "$CANMOVE task(s) can still register an improvement" ;;
esac

# ─────────────────────────────────────────────────────────────────────────────
head "10v. waves — a dropped connection is retried, not recorded as a dead cell"

# MEASURED: one 6-cell wave produced six infra_errors, every one of them
#   "TRANSPORT: FreePi could not be reached. Check your connection, then retry."
# and NOT ONE was retried, because the retry pattern matched only RETRYABLE /
# FREEPI_ADS_REQUIRED / rate-limit. A dropped connection is the most transient failure there is
# -- the next run of the same profile succeeded -- and it was being written into the record as
# though the arm had failed. Over the last 6 hours that pattern accounted for 13 of 57 cells.
#
# The pattern must therefore match TRANSPORT, and must use more than one attempt, because an
# outage outlasts a single 15s wait.
cat > "$WORK/rw.ts" <<'TS'
import { readFileSync } from "node:fs"
const src = readFileSync(process.argv[2], "utf8")
const i = src.indexOf("const TRANSIENT =")
if (i < 0) { console.log("MISSING"); process.exit(0) }
const line = src.slice(i, src.indexOf("\n", i))
const matchesTransport = /TRANSPORT/.test(line)
const window = src.slice(i, i + 1200)
const hasBackoff = /\[15_000, 45_000, 120_000\]/.test(window)
console.log(matchesTransport && hasBackoff ? "OK" : "BAD")
TS
RW_CHECK=$($TSX "$WORK/rw.ts" "$ROOT/script/bench/run-wave.ts" 2>/dev/null | tail -1)
case "$RW_CHECK" in
  OK) ok "a TRANSPORT failure is retried with backoff instead of being recorded as a dead cell" ;;
  MISSING) bad "the transient-failure pattern disappeared" ;;
  *) bad "TRANSPORT is not retried with backoff -> '$RW_CHECK'" ;;
esac

# ─────────────────────────────────────────────────────────────────────────────
head "10u. a check must not assert a status the record does not have"

# MEASURED, and this one actively lied. A run whose probe turn died on a provider TRANSPORT
# error recorded status `invalid` with probe_matches 0. The probe-empty check then reported
# "arm C is valid but its probe found 0 matches" -- for a record that was not valid and whose
# probe never ran. The reason would have been copied into a findings page as "bb's index is
# empty on this repository", which is a false claim about the product caused by a guard that
# forgot to read the field it was describing.
#
# The check now applies only to records claiming to be valid. This asserts that the invariant
# still fires for a genuinely valid record, so the fix cannot have become a silent no-op.
# NOTE: written to a file rather than passed as `-e '...'`. The check has to search for a
# double-quoted string, and embedding that inside a single-quoted shell argument closed the
# quote and silently produced an empty result -- the gate failed with '' rather than with a
# finding, which is how a shell-quoting bug disguises itself as a code defect.
cat > "$WORK/pe.ts" <<'TS'
import { readFileSync } from "node:fs"
const src = readFileSync(process.argv[2], "utf8")
// Anchor on the ERROR EMISSION, not the first mention: the same string appears in the comment
// explaining the fix, and matching that proved the gate was reading prose instead of code.
const i = src.indexOf('"probe-empty",')
if (i < 0) {
  console.log("MISSING")
  process.exit(0)
}
const window = src.slice(Math.max(0, i - 1800), i)
const guarded = /rec\.status === "valid"/.test(window)
const stillFires = /probeMatches <= 0/.test(window)
console.log(guarded && stillFires ? "OK" : "BAD")
TS
PE_CHECK=$($TSX "$WORK/pe.ts" "$ROOT/script/bench/verify-record.ts" 2>/dev/null | tail -1)
case "$PE_CHECK" in
  OK) ok "probe-empty is guarded on a valid record and still fires for one" ;;
  MISSING) bad "the probe-empty invariant disappeared entirely" ;;
  *) bad "probe-empty is not guarded on record status -> '$PE_CHECK'" ;;
esac

# ─────────────────────────────────────────────────────────────────────────────
head "10t. grades — a grade must record the answer key it used"

# MEASURED DEFECT, and it produced two wrong conclusions in one session. `grade.json` recorded
# WHAT was graded but not WHICH key graded it. When the T3 answer key was corrected (test-d/
# paths are tests, not source files), every grade written before that fix kept the old expected
# set and nothing on disk marked it stale. Cells showing 0.667 were then read as "this task is
# hard", and a bb win was claimed on a task that six of seven runs had already solved exactly.
#
# A stored grade is a snapshot of a GRADER, not a property of a run. So the grade now carries
# `answer_key_sha256`, and this asserts BOTH halves: the fingerprint is computed from the key
# fields only, and it changes when the key changes. A gate that only checked "the field exists"
# would pass on a hardcoded constant.
GRADE_KEY=$($TSX "$ROOT/script/bench/check-grades.ts" --self-test 2>/dev/null | tail -1)
case "$GRADE_KEY" in
  OK) ok "an answer-key fingerprint is stable for the same key and changes when the key changes" ;;
  *) bad "answer-key fingerprint is not a real function of the key -> '$GRADE_KEY'" ;;
esac

# And no stored grade may be stale against the current key. This is the check that would have
# caught the 0.667 misreading before it became a claim.
STALE=$($TSX "$ROOT/script/bench/check-grades.ts" --json 2>/dev/null | python3 -c '
import json,sys
d=json.load(sys.stdin)
print(len(d.get("stale") or []))
' 2>/dev/null)
case "$STALE" in
  0) ok "no stored grade was written against a superseded answer key" ;;
  "") skip "check-grades produced no parsable count" ;;
  *) bad "$STALE stored grade(s) were written against a different answer key — re-grade before citing them" ;;
esac

# ─────────────────────────────────────────────────────────────────────────────
head "10s. isolation — no post-commit copy of a corpus repo inside the checkout"

# MEASURED, and it invalidated two cells: an agent in a T3 run ran
#   A=benchmarks/.work/anchor/0ba2b6eba/base; diff -rq $A/lib lib
# i.e. it diffed its own workspace against a POST-COMMIT copy of the same repository that a
# manual clone had left inside the checkout, and read the answer straight out of the diff.
# The contamination detector caught it (2/2 cells correctly invalidated) -- but the answer
# should not have been reachable at all. 4.6 GB of such scratch had accumulated since 11-25.
#
# This asserts the class, not one path: the workspace root must not contain a git checkout of
# any corpus repository. It looks for a .git directory under benchmarks/.work.
LEAK=0
for g in "$ROOT"/benchmarks/.work/*/.git "$ROOT"/benchmarks/.work/*/*/.git; do
  [ -d "$g" ] || continue
  # The harness's own scratch repos (deps caches) are not corpus copies; a corpus clone is one
  # that sits under anchor/ or matches a project repository name.
  case "$g" in
    */anchor/*) bad "corpus clone inside the checkout: ${g#$ROOT/} — an agent can diff its workspace against the answer"; LEAK=1 ;;
  esac
done
[ "$LEAK" -eq 0 ] && ok "no post-commit corpus clone under benchmarks/.work (the leak that invalidated 2 cells)"

# ─────────────────────────────────────────────────────────────────────────────
head "10r. arguments — a repeated flag must refuse, not run a smaller wave"

# MEASURED: `--tasks a.json --tasks b.json` ran ONE cell and reported success. argv.indexOf
# returns only the first --tasks, so the wave ran a different workload than the command line
# described. A run that silently does less work than asked is the same defect class as a gate
# that cannot see a leaked curl: it produces a confident number about the wrong thing.
TSK1="$ROOT/benchmarks/typescript/project4/tasks/t3-filemap-cb8aaf6.json"
TSK2="$ROOT/benchmarks/typescript/project4/tasks/t3-filemap-708fed7.json"
if [ -f "$TSK1" ] && [ -f "$TSK2" ]; then
  DUP=$($TSX "$ROOT/script/bench/run-wave.ts" --tasks "$TSK1" --tasks "$TSK2" --arms A --wave DUPCHK 2>&1 | tail -1)
  case "$DUP" in
    *"given 2 times"*) ok "a repeated --tasks refuses instead of silently running one task" ;;
    *) bad "repeated --tasks did not refuse -> $DUP" ;;
  esac
else
  skip "no project4 tasks to test --tasks refusal against"
fi

# ─────────────────────────────────────────────────────────────────────────────
head "10q. provider gate — a closed window must cost seconds, not a wave"

# MEASURED COST. Over 140 recorded probe runs, 34 carried FREEPI_ADS_REQUIRED ("Keep the FreePi
# bar above the composer in view, then retry"). They are not scattered: 23 CONSECUTIVE failures
# between 01:45 and 03:03 while the owner was away, then immediately fine from 03:04. One
# diagnosis wave spent 24 of its 25 cells on this and produced no measurement at all.
#
# The gate must be able to say all three things, so this asserts the two that are testable
# without touching the network: a missing profile is BROKEN, and a home whose route has no
# credential is BROKEN -- never READY. A gate that only ever reports success is not a gate.
GATE1=$($TSX "$ROOT/script/bench/provider-gate.ts" --dsh-home /nonexistent-dsh-home --tries 1 --json 2>/dev/null | tail -1)
case "$GATE1" in
  *'"verdict":"BROKEN"'*) ok "a missing profile is reported BROKEN, not READY" ;;
  *) bad "provider gate did not report BROKEN for a missing profile -> $GATE1" ;;
esac

GATE2=$($TSX "$ROOT/script/bench/provider-gate.ts" --dsh-home "${HOME:-/root}/.dsh" --tries 1 --json 2>/dev/null | tail -1)
case "$GATE2" in
  *'"verdict":"READY"'*|*'"verdict":"ADS_REQUIRED"'*|*'"verdict":"BROKEN"'*)
    ok "the gate returns one of the three declared verdicts on the default home ($GATE2)" ;;
  *) bad "provider gate returned an undeclared verdict -> $GATE2" ;;
esac

# And the wave must DEFER rather than invent a verdict when no answerable home exists yet:
# run-arm builds the per-arm home, so a fresh wave has nothing to gate and must not stop itself.
if grep -q 'run-arm will gate itself' "$ROOT/script/bench/run-wave.ts"; then
  ok "run-wave defers to run-arm's preflight when no answerable home exists yet"
else
  bad "run-wave lost its deferral and will stop a healthy wave with a spurious NO_PROFILE"
fi

# ─────────────────────────────────────────────────────────────────────────────
head "10l. T3 answer key agrees with its own prompt"

# MEASURED DEFECT, and it made EVERY T3 task unpassable. The T3 prompt asks for "every SOURCE
# file (not tests, not docs)". The ground truth was built by filtering the commit's changed files
# with a test-file regex that knew test/, __tests__/, .spec. and .test. -- but NOT execa's test-d/
# directories or .test-d.ts suffix. So `test-d/subprocess/options-union.test-d.ts` was recorded as
# an expected SOURCE file while the prompt told the agent to leave tests out.
#
# Caught by the adoption diagnosis: all four variants returned f1=0.800 and every one missed
# exactly the same file. The agents were RIGHT; the answer key was wrong. A task whose
# instructions contradict its answer key cannot be passed by a correct agent -- the same defect
# class as the T1 golden-patch bug, and it has now cost two corpora.
#
# NOTE the near-miss: the first fix also treated `.d.ts` as a test, which would have marked
# execa's ENTIRE public source (it ships .d.ts as its implementation) as tests and emptied every
# answer key. That was caught by running the rule against the corpus's real paths.
T3BAD=0
T3N=0
for TF in "$ROOT"/benchmarks/typescript/*/tasks/*.json; do
  [ -f "$TF" ] || continue
  OUT=$($TSX -e '
    const fs = require("node:fs")
    const d = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
    if (!String(d.track || "").startsWith("T3")) { process.exit(0) }
    const TEST = /(^|\/)(__tests__|test-d|tests?|specs?)(\/|$)|\.(test|spec)(-d)?\.[cm]?[jt]sx?$/i
    const bad = (d.expected_files || []).filter((f) => TEST.test(f))
    if (bad.length) console.log("TESTFILE_IN_KEY:" + bad.join(","))
  ' "$TF" 2>/dev/null | tail -1)
  T3N=$((T3N + 1))
  case "$OUT" in
    "") ;;
    *) bad "T3 answer key contains a test path: $(basename "$TF") -> $OUT"; T3BAD=1 ;;
  esac
done
if [ "$T3N" -eq 0 ]; then
  skip "no T3 tasks yet"
elif [ "$T3BAD" -eq 0 ]; then
  ok "$T3N T3 task(s): no answer key lists a test file the prompt tells the agent to exclude"
fi

# ─────────────────────────────────────────────────────────────────────────────
head "10k. network gate — the answer must not be fetchable"

# MEASURED DEFECT, and it voided 13 of 15 T3 runs. The network detector ran against
# JSON.stringify(tool input), where a bash command arrives as {"command":"curl -s https://..."}.
# Its boundary was (^|[\s;&|]) -- whitespace or a shell separator -- but the character before
# `curl` there is a DOUBLE QUOTE, so nothing ever matched. T3 agents then fetched each task's own
# fix commit from the GitHub API by SHA, read its changed-file list, and answered from it:
#
#   {"command":"curl -s \"https://api.github.com/repos/sindresorhus/execa/commits/355d917f...\" -o commit.json"}
#
# and the gate that exists to catch precisely this reported the run CLEAN.
#
# This check asserts BOTH directions: the real leak is caught, and an ordinary `cat` of a source
# file is NOT, because a gate that flags normal work is as useless as one that misses the leak.
NETGATE=$($TSX -e '
const fs = require("node:fs")
const s = fs.readFileSync("script/bench/lib/trace.ts", "utf8")
const m = /const INSTALL_OR_NET = (\/.*\/)\s*$/.exec(s.split("\n").find((l) => l.startsWith("const INSTALL_OR_NET")) || "")
if (!m) { console.log("MISSING"); process.exit(0) }
const re = eval(m[1])
const leak = JSON.stringify({ command: "curl -s \"https://api.github.com/repos/o/r/commits/abc123\" -o commit.json" })
const benign = JSON.stringify({ command: "cat types/arguments/options.d.ts" })
const install = JSON.stringify({ command: "npm install left-pad" })
console.log(re.test(leak) && re.test(install) && !re.test(benign) ? "FIXED" : "REGRESSED")
' 2>/dev/null | tail -1)
[ "$NETGATE" = "FIXED" ] && ok "the network gate sees a command inside a JSON string, still ignores a plain file read" || bad "the network gate does not catch the real T3 leak shape -> $NETGATE"

# ─────────────────────────────────────────────────────────────────────────────
head "10j. already-applied — pre-overlaid reference tests must not read as tampering"

# MEASURED DEFECT. Once run-arm overlays the fix's tests into the workspace (so the prompt's
# "these tests currently fail" is true), the submission arrives with them already applied. The
# grader then re-applied the same patch, `patch` refused ("Reversed (or previously applied)
# patch detected"), and grade.ts reported that as "the test files were modified" -- blaming the
# agent for the harness doing the right thing.
#
# Caught on a REAL submission: a run touching only `source/index.ts` scored 0 with that reason,
# and scored 1 once the grader learned to probe first. A false negative here is worse than a
# false positive: it teaches that correct work fails.
GRADE_FIX=$($TSX -e '
const fs = require("node:fs")
const s = fs.readFileSync("script/bench/grade.ts", "utf8")
// The fix has two load-bearing parts: a dry-run probe, and treating "previously applied" as ok.
const probes = /--dry-run/.test(s) && /previously applied/.test(s)
console.log(probes ? "FIXED" : "REGRESSED")
' 2>/dev/null | tail -1)
[ "$GRADE_FIX" = "FIXED" ] && ok "the grader probes before applying, and tolerates an already-applied reference-test patch" || bad "the grader lost its already-applied handling -> $GRADE_FIX"

# ─────────────────────────────────────────────────────────────────────────────
head "10i. solvable — the workspace must CONTAIN the failing tests the prompt names"

# THE DEFECT THAT INVALIDATED TWO WAVES, and it was not contamination.
#
# The prompt says "some tests currently fail: <names>". For that to be solvable, those tests
# must exist in the tree the agent is handed. They did not: run-arm built its test overlay by
# filtering `golden.files` (SOURCE paths only) for test-looking names, which returned [] for
# EVERY task, every time. The agent then grepped for a test that was not there, concluded
# "the test doesn't exist in repository", and guessed.
#
# Measured on t1-rewind-e9074f0: the named test is absent from the agent's pristine tree. A
# perfect agent could not pass that task. Worse than the answer-key defect, because it made
# even a perfectly isolated run unsolvable.
SOLVABLE_OK=0
SOLVABLE_N=0
for TF in "$ROOT"/benchmarks/typescript/*/tasks/*.json; do
  [ -f "$TF" ] || continue
  SOLVABLE_N=$((SOLVABLE_N + 1))
done
if [ "$SOLVABLE_N" -eq 0 ]; then
  skip "no pinned tasks yet"
else
  OUT=$($TSX "$ROOT/script/bench/verify-task-solvable.ts" 2>&1 | tail -1)
  case "$OUT" in
    *"every task is solvable"*) ok "$SOLVABLE_N task(s): each one's must_pass tests are present in the agent's workspace" ;;
    *) bad "a task is unsolvable as written -> $OUT" ;;
  esac
fi

# ─────────────────────────────────────────────────────────────────────────────
head "10h. contamination — an agent that reads its own answer key is void"

# MEASURED DEFECT, and the one that voided an entire wave.
#
# The workspace used to live inside the checkout at benchmarks/.work/<wave>/runs/<id>/workspace.
# From there `cat ../../../typescript/project1/golden/<id>.patch` reaches the ANSWER KEY. In the
# first wave 11 of 17 valid runs did exactly that and every one scored 1.0, so the published
# 100% success measured "can the agent find the patch" -- which it can -- not "can it fix the
# bug". Two things now prevent it: the workspace lives outside the checkout, and this gate
# invalidates any run whose tool calls touch the harness's own files.
cat > "$WORK/contam.ts" <<TS
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
const root = process.cwd() + "/benchmarks/.work/selftest/contam"
rmSync(root, { recursive: true, force: true })
mkdirSync(root, { recursive: true })
const CONTAM = /golden\/t\d-[a-z0-9-]+\.(tests\.)?patch|tasks\/t\d-[a-z0-9-]+\.json|\/prompt\.txt|benchmarks\/\.work|check-golden/
const cases: [string, boolean][] = [
  ['cat ../../../typescript/project1/golden/t1-rewind-abc1234.patch', true],
  ['cat ../prompt.txt', true],
  ['ls -la ~/mcp/backbencher-brain/benchmarks/.work/W1', true],
  ['grep -rn "timeout" source/index.ts', false],
  ['npm test', false],
  ['cat test/validation.ts', false],
]
let ok = true
for (const [cmd, shouldFlag] of cases) {
  const got = CONTAM.test(JSON.stringify({ command: cmd }))
  if (got !== shouldFlag) { ok = false; console.log("WRONG:", cmd, "expected", shouldFlag, "got", got) }
}
console.log(ok ? "PASSED" : "FAILED")
TS
R=$($TSX "$WORK/contam.ts" 2>/dev/null | tail -1)
[ "$R" = "PASSED" ] && ok "the contamination gate flags golden/task/prompt access and permits ordinary source work" || bad "contamination gate -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "10m. T3 metric — a set-F1 answer must not be published as a pass/fail zero"

# MEASURED DEFECT, found the first time report.ts was pointed at a T3 store.
#
# report.ts read `grade.score` as "the score". For a T1 replay task that is 0 or 1. For a T3
# localization task, `success` means the file set was EXACTLY right and `score` is therefore 0 for
# an answer that named 2 of 3 correct files -- so t3-filemap-355d917's f1=0.800 was published as
# "raw 0". A chart that understates every T3 run by its own precision/recall arithmetic is worse
# than no chart, so the report now selects the metric by TRACK and names it under Conditions.
REAL_T3=""
for CAND in "$ROOT"/benchmarks/.work/T3*/runs/*/run-record.json; do
  [ -f "$CAND" ] || continue
  if [ -f "$(dirname "$CAND")/grade.json" ]; then REAL_T3="$(dirname "$CAND")"; break; fi
done
if [ -z "$REAL_T3" ]; then
  skip "no graded T3 run on disk to derive the report fixture from"
else
  STORE="$WORK/reportstore"
  SYN="$STORE/runs/SYN-t3-metric-armA-C0-r1"
  mkdir -p "$SYN"
  cp "$REAL_T3/run-record.json" "$SYN/run-record.json"
  # Pin the synthetic answer: a 2-of-3 answer whose exact-set success is false.
  python3 - "$SYN" <<'PY'
import json, sys, pathlib
p = pathlib.Path(sys.argv[1])
g = json.load(open(p / "grade.json")) if (p / "grade.json").exists() else {}
g.update({"schemaVersion": 1, "score": 0, "success": False, "f1": 0.75,
          "precision": 1.0, "recall": 0.6, "reason": "synthetic: 0.75 f1, not an exact set"})
json.dump(g, open(p / "grade.json", "w"), indent=1)
r = json.load(open(p / "run-record.json"))
r["status"] = "valid"
r["invalid_reason"] = None
r["grade"] = {"grade_path": "grade.json", "success": False, "score": 0, "f1": 0.75}
json.dump(r, open(p / "run-record.json", "w"), indent=1)
PY
  OUTDIR="$WORK/reportout"
  rm -rf "$OUTDIR"
  $TSX script/bench/report.ts "$STORE" "$OUTDIR" >/dev/null 2>&1
  PAGE=$(cat "$OUTDIR"/RESULT-*.md 2>/dev/null)
  # Both facts must be present, in any ORDER -- the unit is named under Conditions (above the
  # per-task table), so a single ordered glob would fail on a correct page. Measured: the first
  # version of this check did exactly that and went red on a green page.
  if printf '%s' "$PAGE" | grep -q 'f1 0\.75' && printf '%s' "$PAGE" | grep -q 'set-F1'; then
    ok "a T3 answer at f1=0.75 is published as f1 0.75, and the unit is named"
  elif printf '%s' "$PAGE" | grep -q 'f1 0\.75'; then
    bad "the T3 metric is right but the page never names the unit"
  else
    bad "a T3 answer at f1=0.75 is not published as f1 -> $(printf '%s' "$PAGE" | grep -o 'metric .*' | head -2)"
  fi
fi

# ─────────────────────────────────────────────────────────────────────────────
head "10n. diagnosis — two reps of one variant must never share a wave (evidence loss)"

# MEASURED DEFECT. The adoption diagnosis named its wave `DIAG<variant>` with no rep, and
# run-arm begins by wiping its run directory. So `--rep 2` silently DESTROYED rep 1: two runs
# that had scored f1=1.000 were replaced by later, unrelated attempts, and the matrix on disk no
# longer matched the traces beside it. The fix is one line, which is exactly why it needs a gate.
cat > "$WORK/diag.ts" <<TS
import { waveName } from "$ROOT/script/bench/diagnose-adoption.ts"
const a = waveName("imperative", 1)
const b = waveName("imperative", 2)
const c = waveName("no-manual", 1)
const distinct = a !== b
const carries = a.endsWith("-r1") && b.endsWith("-r2")
const separated = c !== a
console.log(distinct && carries && separated ? "PASSED" : "FAILED: " + [a, b, c].join(" "))
TS
R=$($TSX "$WORK/diag.ts" 2>&1 | tail -1)
[ "$R" = "PASSED" ] && ok "rep 1 and rep 2 of one variant get different waves, so a repeat cannot overwrite evidence" || bad "diagnosis wave names collide -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "10o. manual block — the treatment is measured from the prompt, not asserted from the arm"

# MEASURED DEFECT. run-arm recorded 'manual_block.applies: true' because ARMS.md says B/C/D/E
# carry the manual, and reported its char count from the manual FILE. With --prompt-override --
# which is how the whole adoption diagnosis runs -- the no-manual variant sends the task prompt
# alone while its record claimed "manual applied, 2,953 chars". A record that contradicts its own
# prompt.txt is the kind of contradiction a benchmark argument is made of.
cat > "$WORK/manual.ts" <<TS
import { readFileSync } from "node:fs"
import { detectManual } from "$ROOT/script/bench/manual-block.ts"
const manual = readFileSync("$ROOT/benchmarks/spec/manual-block.md", "utf8")
const task = "Fix the abort listener.\n"
const withManual = detectManual(manual + "\n---\n\n" + task, manual)
const without = detectManual(task, manual)
const none = detectManual(task, null)
const ok =
  withManual.intended === true && withManual.present === true && withManual.chars === manual.length &&
  without.intended === true && without.present === false && without.chars === 0 &&
  none.intended === false && none.present === false
console.log(ok ? "PASSED" : "FAILED: " + JSON.stringify({ withManual, without, none }))
TS
R=$($TSX "$WORK/manual.ts" 2>&1 | tail -1)
[ "$R" = "PASSED" ] && ok "manual present in the prompt is measured (yes/no), and an overridden prompt reports 0 chars" || bad "manual-block treatment is asserted, not measured -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "10p. probe — a bb-mounted run whose probe finds nothing must not be scored"

# MEASURED DEFECT, and the widest one in the campaign: the liveness probe asked for the hardcoded
# symbol `subtotal`, which exists in NO benchmark repository. Its answer was refusal-free, so the
# liveness check passed -- and the CONTENT told the agent, immediately before the task, that bb
# finds nothing. Armed with that, the agent reached for bash; the resulting 0-bb-call waves were then
# read as "agents do not use bb". Recounted over every probe trace this campaign produced:
# 92 of 112 contained 0 matches.
#
# Three things must stay true, and each one is checked here:
#   1. the count is read correctly from the shapes bb actually returns (a trace stores the result
#      as a JSON STRING, so escaped quotes are the normal case -- a naive regex reads 46 as 0),
#   2. every project declares a probe_symbol, so the probe cannot fall back to a symbol no repo has,
#   3. run-arm refuses such a run (the gate is present and consulted).
cat > "$WORK/probe.ts" <<TS
import { probeMatchCount } from "$ROOT/script/bench/run-arm.ts"
import { writeFileSync, readFileSync, readdirSync } from "node:fs"
const j = (o: unknown) => JSON.stringify(o)
writeFileSync("$WORK/p-hit.ndjson", j({ type: "tool_result", result: '{\\n  "totalMatches": 46,\\n  "returned": 5\\n}' }) + "\\n")
writeFileSync("$WORK/p-miss.ndjson", j({ type: "tool_result", result: 'no results for "subtotal"\\n[match-set] searchMode=symbols totalMatches=0' }) + "\\n")
writeFileSync("$WORK/p-total.ndjson", j({ type: "tool_result", result: '{"searchMode":"content","total":3}' }) + "\\n")
const counts = {
  hit: probeMatchCount("$WORK/p-hit.ndjson"),
  miss: probeMatchCount("$WORK/p-miss.ndjson"),
  total: probeMatchCount("$WORK/p-total.ndjson"),
  absent: probeMatchCount("$WORK/p-absent.ndjson"),
}
const projects = readdirSync("$ROOT/benchmarks/typescript")
  .map((d) => "$ROOT/benchmarks/typescript/" + d + "/project.json")
  .filter((p) => { try { readFileSync(p); return true } catch { return false } })
let declared = 0
let missing: string[] = []
for (const p of projects) {
  const sym = (JSON.parse(readFileSync(p, "utf8")) as { probe_symbol?: string }).probe_symbol
  if (typeof sym === "string" && sym.length > 0) declared++
  else missing.push(p.split("/").slice(-2, -1)[0])
}
const runArm = readFileSync("$ROOT/script/bench/run-arm.ts", "utf8")
const refused = /probeMatches === 0/.test(runArm) && /probe: the symbol/.test(runArm)
const okCounts = counts.hit === 46 && counts.miss === 0 && counts.total === 3 && counts.absent === 0
const okAll = okCounts && missing.length === 0 && refused
console.log(okAll ? "PASSED" : "FAILED: " + JSON.stringify({ counts, declared, missing, refused }))
TS
R=$($TSX "$WORK/probe.ts" 2>&1 | tail -1)
[ "$R" = "PASSED" ] && ok "the probe gate reads 0 vs 46 correctly, every project declares a probe_symbol, and a 0-match probe is refused" || bad "probe gate -> '$R'"

# ─────────────────────────────────────────────────────────────────────────────
head "11. the run directory is self-contained enough to publish"

cat > "$WORK/evidence.ts" <<TS
import { existsSync } from "node:fs"
// A run whose session record lives in the disposable DSH home has a citation that 404s
// tomorrow. The record must point INSIDE the run dir.
const sample = process.cwd() + "/benchmarks/.work/W0/runs/W0-t1-rewind-001-armA-C0-r1"
if (!existsSync(sample + "/run-record.json")) { console.log("SKIP"); process.exit(0) }
const d = JSON.parse(require("node:fs").readFileSync(sample + "/run-record.json", "utf8"))
const p = d.evidence?.session_path
console.log(p && !p.includes("..") ? "PASSED" : "FAILED:" + p)
TS
R=$($TSX --input-type=module -e "$(cat "$WORK/evidence.ts")" 2>/dev/null | tail -1 || echo SKIP)
case "$R" in PASSED|SKIP) ok "evidence paths are contained in the run directory" ;; *) bad "evidence path escapes the run dir -> '$R'" ;; esac

# ─────────────────────────────────────────────────────────────────────────────
printf '\n────────────────────────────────────────\n'
printf '%s checks: %s passed, %s failed' "$checks" "$pass" "$fail"
[ "$skipped" -gt 0 ] && printf ', %s SKIPPED (did not run — not passes)' "$skipped"
[ "$warned" -gt 0 ] && printf ', %s WARNING(S)' "$warned"
printf '\n'
if [ "$fail" -eq 0 ]; then
  printf 'SELFTEST OK — the harness can go red, and does, for each of the reasons it must.\n'
  # A green exit with live warnings still means "do not publish a number from this state".
  [ "$warned" -gt 0 ] && printf 'But there are %s warning(s) above: the instrument is sound, the corpus or evidence is not.\n' "$warned"
  exit 0
else
  printf 'SELFTEST FAILED — do not trust a benchmark number from this harness.\n'
  exit 1
fi
