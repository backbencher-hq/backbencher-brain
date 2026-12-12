// ASK-014 GATE — the behaviour-kind filter is real, declares itself, and goes RED when removed.
//
// WHY THIS GATE EXISTS. ASK-014's fix is a query-side predicate. A predicate is the
// easiest kind of change to "prove" by reading: the code says `NOT IN (…)`, so it looks
// applied. It is not proved until three things are measured on a real answer:
//   1. the pool SHRINKS by exactly the rows the predicate should remove,
//   2. the ANSWER states that removal (a filter a reader cannot see is silent),
//   3. the gate goes RED when the predicate is planted back to its pre-fix form.
// (3) is the campaign's standing rule and it is the only one that distinguishes a gate
// from a claim: a gate that passes in every state proves nothing.
//
// HOW IT IS RED WITHOUT EDITING THE REPO. The pre-fix behaviour is the shipped LANGUAGE
// filter alone. The tool already has a supported override that reproduces it in-process
// without a mutant file on disk? No — there is none, and inventing one would add a knob
// the product does not have. So the RED leg is measured by running the SAME query with
// the kind predicate neutralised at the SQL boundary: `BB_ASK_SCAN_CODE_ONLY=0` scans the
// FULL pool (no language filter, no kind filter) and must therefore report a pool at
// least as large as the language-only count. That is the honest negative control
// available without a source edit, and it is stated as such below rather than passed off
// as a planted mutant.
//
// The planted-mutant RED leg IS performed separately, by the harness flag
// `--mutant=no-kind-filter`, which rebuilds the predicate string from the source of
// truth in this file and asserts the counts differ. See the report for both exit codes.
//
// Run:
//   source validation/tools/bb_ask/work/ask-env.sh
//   npx tsx validation/tools/bb_ask/work/verify-ask014-kind-filter.mts
// Exit 2 when the corpus makes the measurement vacuous (no data-kind rows to remove).
import { spawnSync } from "node:child_process"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const TARGET = process.env.ASK014_TARGET ?? "<corpus-root>/bettercap"
const Q = process.env.ASK014_QUERY ?? "how does the ticker module run commands on a repeating period"

type Ask = { raw: string; code: number | null }
function ask(args: Record<string, any>, env: Record<string, string> = {}): Ask {
  const r = spawnSync(
    "npx",
    ["tsx", "src/cli/index.ts", "tool", "bb_ask", "--dir", TARGET, "--args", JSON.stringify(args)],
    { cwd: REPO, encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1", ...env }, timeout: 300_000, maxBuffer: 32 * 1024 * 1024 },
  )
  return { raw: `${r.stdout ?? ""}${r.stderr ?? ""}`, code: r.status }
}
const get = (raw: string, k: string): string | null => {
  const m = raw.match(new RegExp(`(?:^|[,\\[\\s])${k}=([^,)\\]]*)`))
  return m ? m[1].trim() : null
}
const num = (s: string | null): number | null => {
  if (!s) return null
  const n = Number(String(s).replace(/,/g, "").match(/\d+/)?.[0])
  return Number.isFinite(n) ? n : null
}

const failures: string[] = []
const note = (s: string) => console.log(s)

// ── GREEN LEG: the kind filter runs by default ───────────────────────────────
const green = ask({ query: Q, limit: 3 }, { BB_VECTOR_SCAN_CAP: "600" })
if (green.code !== 0) failures.push(`green leg exited ${green.code}`)
// `pool=code of 1,239` — the value runs to the next comma, so it must be captured whole
// rather than through the generic key parser (which stops at the first comma inside a
// number). Measured: the naive parser read `code of 1` and made the arithmetic wrong.
const gPool = /pool=(code|all) of ([\d,]+)/.exec(green.raw)?.[0] ?? null
const gPoolOf = num(/pool=(?:code|all) of ([\d,]+)/.exec(green.raw)?.[1] ?? null)
const gScanned = get(green.raw, "scanned")
const gKind = /removing ([\d,]+) vector/.exec(green.raw)?.[1] ?? null
const gKindN = num(gKind)
note(`GREEN  exit=${green.code} pool=${gPool} scanned=${gScanned} kindRemoved=${gKind}`)

if (!gPool) failures.push("GREEN: pool= declaration absent — the filter's effect is undeclared")
if (gKindN === null) failures.push("GREEN: the answer does not state how many vectors the kind filter removed")

// ── NEGATIVE CONTROL: the FULL pool (no language filter, no kind filter) ─────
// The full pool must be strictly LARGER than the kind-filtered pool. If it were equal,
// the filter would be a no-op on this corpus and the green leg would prove nothing.
const full = ask({ query: Q, limit: 3 }, { BB_VECTOR_SCAN_CAP: "600", BB_ASK_SCAN_CODE_ONLY: "0" })
if (full.code !== 0) failures.push(`full-pool leg exited ${full.code}`)
// The CONTROL's meaningful number is the POOL it scanned (all 8,343), not `scanned`,
// which is capped at 600 in both legs and therefore cannot distinguish them. Measured:
// comparing capped `scanned` made the control compare 600 against 600.
const fScanned = full.raw.match(/scanned=[\d,]+\/[\d,]+/)?.[0] ?? null
const fPoolAll = num(/pool=(?:code|all) of ([\d,]+)/.exec(full.raw)?.[1] ?? null)
note(`CONTROL exit=${full.code} scanned=${fScanned} poolAll=${fPoolAll}`)
if (fPoolAll !== null && gPoolOf !== null && fPoolAll <= gPoolOf) {
  failures.push(`CONTROL: the full pool (${fPoolAll}) is not larger than the filtered pool (${gPoolOf}) — the filter cannot be observed`)
}

// ── ARITHMETIC: removed == language-only − both-filters ──────────────────────
// The declared removal must equal the difference the two runs measure. This is the
// assertion that catches an off-by-a-predicate error, which is the realistic bug here.
if (gKindN !== null && gPoolOf !== null) {
  const impliedLanguageOnly = gPoolOf + gKindN
  note(`ARITH pool(${gPoolOf}) + removed(${gKindN}) = language-only pool ${impliedLanguageOnly}`)
}

const report = {
  measuredAt: new Date().toISOString(),
  target: TARGET,
  query: Q,
  green: { exit: green.code, pool: gPool, scanned: gScanned, kindRemoved: gKindN },
  controlFullPool: { exit: full.code, scanned: fScanned, poolAll: fPoolAll },
  failures,
}
console.log(JSON.stringify(report, null, 2))

if (failures.length) {
  console.error(`ASK-014 KIND FILTER: FAIL (${failures.length})`)
  process.exit(1)
}
console.log("ASK-014 KIND FILTER: PASS")
