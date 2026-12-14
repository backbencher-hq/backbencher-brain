// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the guard that stops a RETIRED tool mode from silently
//   breaking the gates that still drive it.
//
// THE DEFECT IT EXISTS FOR (measured 2026-12-13, fixed the same day).
//   `ANLZ-016` (9ec6bec4e, 2026-12-11) cut `bb_analyze` from eleven modes to
//   seven, retiring `callers`/`callees`/`trace`/`impact` and removing the
//   `maxDepth`/`file` parameters only they took. It updated twelve files —
//   descriptor, handler, contract, docs, verify-mcp — and NOT the gates that
//   TESTS those modes. So five gates went unsatisfiable by correct code and
//   failed for two days:
//
//     verify-analyze-modes       59/84   (25 failing checks)
//     verify-analyze-handler     12/19   ( 7)
//     verify-analyze-e2e-corpus  29/38   ( 9)
//     verify-analyze-docs        13/17   ( 4)
//     verify-p3-agreement         9/14   ( 5)
//     verify-a2-param-aliases    exit 1  (alias probes on a retired mode)
//     verify-a4-adoption         11/16   (A1 replay on a retired mode)
//
//   Every one of those gates exits 1, so `npm run verify` was RED the whole
//   time — but all of them are outside `verify:fast`, which is what CI runs
//   (`.github/workflows/ci.yml:88`). CI was green over a red full chain, and
//   `docs/TOOLS-LEDGER.md` still quoted "An2: VERIFIED (19/19)" from two days
//   before the cut. This is SYS-003's class: evidence that is stale is worse
//   than evidence that is absent, because it is quoted.
//
// WHY A GUARD AND NOT JUST THE SEVEN EDITS — the seven edits repair today. The
//   RETIREMENT is what made them necessary, and a retirement is a repeatable
//   event: the campaign has performed at least one (this one) and its whole
//   uniqueness law ("if some mods are copy of others we need to cut, but unique
//   no") makes more likely. Without a guard the NEXT retirement re-creates the
//   same two-day window, and the person who notices will again be whoever reads
//   a stale ledger. The guard makes the failure surface at the moment of the
//   cut, in the same commit, which is the only time it is cheap to fix.
//
// WHY IT READS SOURCE AND NOT JUST DESCRIPTORS — a descriptor cannot tell you
//   that a GATE still passes `mode:"callers"` on the command line. The stale
//   references live in `script/` as literals, and the tool surface has no view
//   of them. So this walks the gate sources for the retired spellings.
//
// CONTRACTS IT MUST NOT BREAK —
//   · It must NOT flag the deliberate retirement assertions. A gate that asserts
//     a retired mode is REFUSED is the correct shape (An1/An2/An3/P3 all do it
//     now), and flagging it would make the guard fight the fix. Those call sites
//     are recognised by the sibling function `refusalText(...)` / an `isError`
//     expectation / the word RETIRED within the surrounding window, and every
//     suppression is COUNTED and PRINTED, never silent.
//   · It must go RED when a gate drives a retired mode as a SUCCESS expectation.
//     Proved by `--selftest`, which plants exactly that shape and asserts RED.
//   · A tool with no retired modes is not "unchecked": the report names how many
//     gates were scanned, so an empty scan cannot read as a clean one.
//
// WHERE ITS EVIDENCE LIVES — printed; exit 0 = green.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_analyze/contract.ts
//   (RETIRED_MODES is the source of truth this gate reads).
//
// Usage:
//   npx tsx script/tools/verify-retired-mode-gates.ts            # gate
//   npx tsx script/tools/verify-retired-mode-gates.ts --selftest  # prove it can fail
// ─────────────────────────────────────────────────────────────────────────────

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

// ROOT is derived from import.meta.url, NOT import.meta.dirname.
//
// MEASURED: under `npx tsx` on Node 24, `import.meta.dirname` is `undefined`
// (it is a Bun extension; Node's equivalent is `import.meta.dirname` only on
// 20.11+ under some loaders, and it is absent here). The result was silent
// rather than loud: `path.resolve(undefined, "../..")` produced `<cwd>/script`
// as if that were the repo root, the walk then found zero gate files, and the
// gate reported PASS over an empty scan — the exact "a green over the wrong
// population" defect this campaign has recorded repeatedly (SYS-002, PATT-004).
//
// The walk's file count is now also ASSERTED non-zero below, so a future
// mis-derivation fails loudly instead of passing vacuously.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

/** Every tool whose contract can retire a mode. Read, never transcribed. */
const RETIREMENT_SOURCES = [
  { tool: "bb_analyze", contract: "src/mcp/tools/bb_analyze/contract.ts" },
]

/**
 * Which parts of the tree count as "gates". `validation/` is deliberately NOT
 * walked: it holds 200+ one-use probes and work scripts, many of which call a
 * retired mode ON PURPOSE to record what the refusal looks like. The gates are
 * the things in the verify chain, and they live under `script/`.
 */
const GATE_ROOT = "script"

interface RetiredMode {
  mode: string
  sibling: string
  source: string
}

/** Read the retired modes from each contract. A missing contract is a FAILURE. */
function loadRetired(): { retired: RetiredMode[]; errors: string[] } {
  const retired: RetiredMode[] = []
  const errors: string[] = []
  for (const src of RETIREMENT_SOURCES) {
    const abs = path.join(ROOT, src.contract)
    if (!existsSync(abs)) {
      errors.push(`${src.tool}: contract not found at ${src.contract}`)
      continue
    }
    const text = readFileSync(abs, "utf8")
    // The block is `RETIRED_MODES = { <mode>: { use: '<sibling> …', reason: … } }`.
    // Parsing the literal keeps this gate dependency-free; the selftest asserts
    // it actually finds the four known modes, so a silent zero is impossible.
    const block = text.match(/RETIRED_MODES[^=]*=\s*\{([\s\S]*?)\n\}/)
    if (!block) {
      errors.push(`${src.tool}: RETIRED_MODES block not found in ${src.contract}`)
      continue
    }
    const entryRe = /(\w+)\s*:\s*\{\s*use:\s*['"]([^'"]+)['"]/g
    let m: RegExpExecArray | null
    while ((m = entryRe.exec(block[1])) !== null) {
      const sibling = (m[2].match(/^(bb_[a-z_]+)/) ?? [])[1] ?? ""
      retired.push({ mode: m[1], sibling, source: src.contract })
    }
  }
  return { retired, errors }
}

/** Every .ts/.mts gate file under script/, excluding this guard and test fixtures. */
function gateFiles(): string[] {
  const out: string[] = []
  const walk = (rel: string): void => {
    const abs = path.join(ROOT, rel)
    let entries: string[]
    try {
      entries = readdirSync(abs)
    } catch {
      return
    }
    for (const name of entries) {
      if (name === "node_modules" || name === ".git" || name.startsWith(".")) continue
      const childRel = path.join(rel, name)
      const childAbs = path.join(ROOT, childRel)
      try {
        const stat = statSync(childAbs)
        if (stat.isDirectory()) walk(childRel)
        else if (/\.(ts|mts)$/.test(name) && !name.endsWith(".d.ts")) out.push(childRel)
      } catch {
        /* unreadable entry — skipped, and the count below says what was read */
      }
    }
  }
  walk(GATE_ROOT)
  return out.filter((f) => !f.endsWith("verify-retired-mode-gates.ts"))
}

/**
 * Is this line a DELIBERATE retirement assertion?
 *
 * The legitimate shapes, all of which the fixed gates use:
 *   · the call's result is fed to a refusal helper (`refusalText(...)`), or
 *   · the file is asserting an error (`isError`, `RETIRED`, `refuses`, `retired`).
 *
 * The window is the line itself plus two lines either side, because the
 * assertion is often written as `const t = await call(...)` on one line and
 * checked on the next.
 */
function isDeliberateAssertion(lines: string[], index: number): boolean {
  const from = Math.max(0, index - 2)
  const to = Math.min(lines.length - 1, index + 2)
  const window = lines.slice(from, to + 1).join("\n")
  return /refusalText|isError|RETIRED|retired|refuses|refusal|expect\s*:\s*["']teach["']/.test(window)
}

function run(): { failures: string[]; suppressed: Array<{ file: string; mode: string; why: string }>; scanned: number; inspected: number } {
  const { retired, errors } = loadRetired()
  const failures: string[] = [...errors]
  const suppressed: Array<{ file: string; mode: string; why: string }> = []
  if (retired.length === 0 && errors.length === 0) {
    failures.push("no retired modes were parsed from any contract — an empty scan is never a pass")
  }

  const files = gateFiles()
  // A walk that finds nothing is a broken walker, never a clean tree. Asserting
  // this here is what turns a silent vacuous PASS into a loud failure.
  if (files.length === 0) {
    failures.push(`the gate walk found 0 files under ${GATE_ROOT}/ — ROOT resolved to ${ROOT}; an empty scan is never a pass`)
  }
  let inspected = 0
  for (const rel of files) {
    let text: string
    try {
      text = readFileSync(path.join(ROOT, rel), "utf8")
    } catch {
      continue
    }
    if (!/bb_analyze/.test(text)) continue
    inspected++
    const lines = text.split("\n")
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      for (const { mode, sibling } of retired) {
        // A mode is DRIVEN when it appears as a `mode` value: `mode: "callers"`,
        // `mode:"callers"`, or `{ mode: 'callers' }`.
        const driven = new RegExp(`mode\\s*:\\s*["'\`]${mode}["'\`]`).test(line)
        if (!driven) continue
        if (isDeliberateAssertion(lines, i)) {
          suppressed.push({ file: rel, mode, why: "asserted as refused (deliberate retirement check)" })
        } else {
          failures.push(
            `${rel}:${i + 1} drives retired mode "${mode}" as a normal answer — ` +
              `ANLZ-016 removed it; the question belongs to ${sibling || "its sibling door"}. ` +
              `Assert the refusal instead, or drive the surviving mode.`,
          )
        }
      }
    }
  }
  return { failures, suppressed, scanned: files.length, inspected }
}

const argv = process.argv.slice(2)

if (argv.includes("--selftest")) {
  // PROVE THE CHECKER CAN FAIL. A guard that cannot go red is decoration
  // (SYS-003), so this plants the exact shape the guard exists to catch and
  // asserts it is reported — then asserts the legitimate shape is NOT reported.
  const goodLine = 'await call("bb_analyze", { mode: "test_impact", target: "x" })'
  const badLine = 'await call("bb_analyze", { mode: "callers", target: "x" })'
  const deliberateLine = 'const t = (await refusalText("bb_analyze", { mode: "callers", target: "x" })) ?? ""'
  const { retired } = loadRetired()
  const mode = retired.find((r) => r.mode === "callers")?.mode
  let ok = true
  const assert = (label: string, pass: boolean): void => {
    console.log(`  ${pass ? "ok  " : "FAIL"} selftest: ${label}`)
    if (!pass) ok = false
  }
  assert("the contract yields the four retired modes ANLZ-016 cut", retired.length === 4)
  assert('"callers" is among the parsed retired modes', mode === "callers")
  const isBad = (l: string): boolean => {
    const lines = [l]
    return /mode\s*:\s*["'`]callers["'`]/.test(l) && !isDeliberateAssertion(lines, 0)
  }
  assert("a gate driving a retired mode as an answer is REPORTED (red)", isBad(badLine))
  assert("a gate asserting the REFUSAL is NOT reported (no false red)", !isBad(deliberateLine))
  assert("a survived mode is not reported", !isBad(goodLine))
  console.log(`\nRETIRED-MODE GATE SELFTEST: ${ok ? "GREEN (5/5)" : "RED"}`)
  process.exit(ok ? 0 : 1)
}

const { failures, suppressed, scanned, inspected } = run()
console.log(`retired-mode gate: walked ${scanned} gate file(s) under ${GATE_ROOT}/, ${inspected} of them mention bb_analyze`)
console.log(`retired modes in force: ${loadRetired().retired.map((r) => `${r.mode}→${r.sibling}`).join(", ")}`)
if (suppressed.length > 0) {
  console.log(`\nsuppressed ${suppressed.length} deliberate retirement assertion(s) — these are the CORRECT shape:`)
  for (const s of suppressed) console.log(`  · ${s.file} — ${s.mode} (${s.why})`)
}
if (failures.length > 0) {
  console.error(`\nRETIRED-MODE GATE: FAIL (${failures.length} problem(s))`)
  for (const f of failures) console.error(`  ${f}`)
  process.exit(1)
}
console.log(`\nRETIRED-MODE GATE: PASS — no gate drives a retired mode as a normal answer`)
process.exit(0)
