// FALSIFIER for the lua oracle's ARM 2 PARAMETER GUARD.
//
// ── THE DEFECT, IN ONE SENTENCE ─────────────────────────────────────────────────────────────
//
// ARM 2 scores a BARE call by its NAME against the corpus's unique declaration of that name, but a
// bare `fn(...)` inside `function M.arify(fn, argc)` calls the CALLER-SUPPLIED function — nothing the
// corpus declares. ARM 3 has always asked "is this receiver a parameter or local in scope of its
// file?"; ARM 2 never asked, so the same shadowing mistake was guarded in one arm and unguarded in
// the other. Measured on `.tmp-s2-lua` (re-indexed 2026-12-14):
//
//   4 UNBOUND misses — all four are a parameter called `fn` whose only corpus declaration is an
//     unrelated `local fn = function()` in `tests/plenary/async/util_spec.lua:9`
//   2 FALSE PASSES — `fun.lua:18` `map` and `job.lua:333` `cb` are PARAMETERS the store bound
//     ACROSS FILES by leaf collision (`lua/plenary/iterators.lua`, `lua/plenary/async/util.lua`).
//     The arm scored both as PASS, so the defect was hiding two real mis-binds as well as inventing
//     four misses.
//
// ── WHAT RED AND GREEN MEAN HERE ───────────────────────────────────────────────────────────
//
// This falsifier does not re-implement the guard; it runs THE SHIPPED ORACLE TWICE.
//   GREEN: the current `oracle-lua.ts`, whose output must show 0 `fn` misses and exactly 2
//          parameter-collision misses, decided >= 500.
//   RED  : a copy of the SAME file with the guard's `continue` removed (the guard text is still
//          present, it just never fires) — the pre-fix behaviour, which must reproduce the 4 `fn`
//          misses and must NOT report the 2 collisions.
// A test that only ran GREEN would pass against the unfixed file too, which is why RED is asserted
// to FAIL the property. Nothing under `src/` is read or written.
//
//   npx tsx validation/second-lanes/lua/verify-arm2-param-scope.ts
import { execFileSync } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const REPO = path.resolve(import.meta.dirname, "../../..")
const ORACLE = path.join(REPO, "validation/second-lanes/lua/oracle-lua.ts")
const DB = path.join(REPO, ".tmp-s2-lua/projects/5762de0255fa44798f0d2c0ae0fa42ac4c1e6008/brain.db")
const CORPUS = "<corpus-root>/bb_tests/repositories/plenary.nvim"

let failures = 0
const check = (ok: boolean, label: string, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`)
  if (!ok) failures++
}

const run = (file: string): string =>
  execFileSync("npx", ["tsx", file, DB, CORPUS], { cwd: REPO, encoding: "utf8", maxBuffer: 64 << 20 })

/** pull `DECIDED n · WRONG m · wrong-rate r%` out of an oracle run. */
const decided = (out: string): number => Number(/DECIDED (\d+)/.exec(out)?.[1] ?? NaN)
const wrong = (out: string): number => Number(/WRONG (\d+)/.exec(out)?.[1] ?? NaN)

for (const [what, p] of [["store", DB], ["corpus", CORPUS]] as const)
  if (!fs.existsSync(p)) {
    console.log(`  SKIP  ${what} not present at ${p} — nothing to falsify`)
    process.exit(0)
  }

// ── GREEN: the shipped oracle ────────────────────────────────────────────────────────────────
const green = run(ORACLE)
const greenArm2 = /ARM 2 plant-plant\s*:\s*(\d+) decided · (\d+)/.exec(green)!
const greenDecided = decided(green)
const greenWrong = wrong(green)
const greenArm2Misses = [...green.matchAll(/^ {6}calls:(\w+) src=(\S+):(\d+).*?$/gm)].map((m) => m[0].trim())

console.log("GREEN — shipped oracle-lua.ts")
check(Number.isFinite(greenDecided) && greenDecided >= 500, "decided rows meet the >=500 quotable floor", `decided=${greenDecided}`)
check(greenArm2Misses.filter((r) => /\bcalls:fn\b/.test(r)).length === 0, "no `fn` parameter miss survives")
check(
  greenArm2Misses.filter((r) => /binds a PARAMETER name to/.test(r)).length === 2,
  "the 2 parameter->foreign-file collisions are now SCORED as wrong (they were PASSES)",
  greenArm2Misses.filter((r) => /PARAMETER/.test(r)).join(" | "),
)
check(greenArm2Misses.length === 2, "ARM 2 has exactly 2 misses, both collision-scored", `got ${greenArm2Misses.length}`)
check(greenWrong === 41 && greenDecided === 963, "wrong-rate is 41/963 = 4.258%", `${greenWrong}/${greenDecided}`)

// ── RED: the same file with the guard disarmed ──────────────────────────────────────────────
const src = fs.readFileSync(ORACLE, "utf8")
const marker = 'why("arm2: bare call on a parameter/local of the calling file (unbound)")'
const idx = src.indexOf(marker)
check(idx > 0, "the guard text this falsifier disarms is present in the shipped oracle")
if (idx > 0) {
  // keep the guard reachable but make BOTH of its branches fall through to the old name-keyed path
  const red = src
    .replace(/if \(paramScope !== undefined && paramScope\.has\(name\) && !shadowsName\(r\.srcfile, name\)\) \{/, "if (false) {")
  const tmp = path.join(os.tmpdir(), `oracle-red-${process.pid}.ts`)
  // the temp file must sit beside the repo's node_modules for `better-sqlite3` to resolve
  const redPath = path.join(path.dirname(ORACLE), `tmp-red-${process.pid}.ts`)
  fs.writeFileSync(redPath, red)
  try {
    const redOut = run(redPath)
    const redMisses = [...redOut.matchAll(/^ {6}calls:(\w+) src=(\S+):(\d+).*?$/gm)].map((m) => m[0].trim())
    console.log("RED — same oracle with the parameter guard disarmed")
    check(redMisses.filter((r) => /\bcalls:fn\b/.test(r)).length === 4, "RED reproduces the 4 `fn` phantom misses", `got ${redMisses.filter((r) => /calls:fn/.test(r)).length}`)
    check(redMisses.filter((r) => /PARAMETER name/.test(r)).length === 0, "RED does NOT report the 2 collisions (they were silent PASSES)")
    check(wrong(redOut) === 43 && decided(redOut) === 967, "RED reproduces the pre-fix 43/967 = 4.447%", `${wrong(redOut)}/${decided(redOut)}`)
  } finally {
    fs.rmSync(redPath, { force: true })
  }
  void tmp
}

// ── the LUA analyzer must be untouched by this fix ──────────────────────────────────────────
//
// The assertion is scoped to the files THIS lane is allowed to edit (`real-lua-analyzer.ts`,
// `lua-*.ts`), not to all of `src/`: this is a shared workspace where other lanes hold concurrent
// modifications to unrelated analyzers, and a whole-`src/` check would fail on their work rather
// than on anything this fix did. A defect in the ORACLE is fixed in the ORACLE.
try {
  const dirty = execFileSync(
    "git",
    ["status", "--porcelain", "--", "src/ast/real-lua-analyzer.ts", "src/ast/lua-*"],
    { cwd: REPO, encoding: "utf8" },
  ).trim()
  check(dirty === "", "no lua analyzer under src/ was edited (this fix is in the ORACLE only)", dirty)
} catch {
  console.log("  SKIP  git not available — lua analyzer cleanliness not asserted")
}

console.log(failures === 0 ? "\nVERIFY: GREEN (guard lands) and RED (guard needed) both hold. exit 0" : `\nVERIFY FAILED: ${failures} check(s)`)
process.exit(failures === 0 ? 0 : 1)
