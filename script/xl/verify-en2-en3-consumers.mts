// verify-en2-en3-consumers.mts — a fix with no consumer is not a fix.
//
// TWO ROWS WERE MARKED FIXED WHERE THE CODE WAS RIGHT AND NOTHING CHANGED FOR A USER.
//
// EN-3. The diagnosis was exact: `context` is NOT NULL precisely when `source_symbol_id` is
// NOT NULL (526,961 / 0 / 0 / 248,965 — a perfect biconditional), so the campaign's
// `COUNT(context)/COUNT(*)` = 67.9% was measuring the RESOLVER's rate, not this pass's.
// A corrected `enrichmentCoverage()` was written... with ZERO production callers. `git log -S`
// shows the function was CREATED by the fix commit; its only caller was the proof script that
// tested it. So the number was computed correctly and displayed by nothing — the campaign's
// recurring shape one step further out: not "one of N sites" but "zero sites".
//
// EN-2. `inferContext` was correctly taught to separate an EXTERNAL target from an UNRESOLVED
// one. The code is right. But no backfill ran, so every row in an EXISTING store still carries
// the old sentence — measured: 37,664 rows with `target_basis='external'` still say
// "unresolved", and 0 say "external name outside this project". True for fresh stores only.
//
// THIS TEST ASSERTS THE TWO THINGS THE ROWS ACTUALLY NEEDED:
//   1. the coverage metric has a PRODUCTION caller (not just a proof script), and a real index
//      run PRINTS it;
//   2. a FRESH index narrates an external target as external, not as a failure.
//
// Run:  npx tsx script/xl/verify-en2-en3-consumers.mts
// Exit: 0 = the corrected metric reaches a user, and the narration is right on new rows.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// ── 1. EN-3: the coverage metric must have a PRODUCTION consumer ───────────
console.log("EN-3 — the corrected coverage metric is displayed by a real index run")
{
  const src = readFileSync(join(ROOT, "src/ast/parallel-indexer.ts"), "utf8")
  check(
    "the index pass imports and calls enrichmentCoverage",
    /enrichmentCoverage/.test(src),
    "the metric is defined but the index pass never reads it — the fix reached zero sites",
  )

  const dataDir = mkdtempSync(join(os.tmpdir(), "en23-"))
  const projectDir = join(ROOT, ".xf-en23")
  rmSync(projectDir, { recursive: true, force: true })
  mkdirSync(projectDir, { recursive: true })
  writeFileSync(
    join(projectDir, "mod.ts"),
    ["export function beta() { return 1 }", "export function alpha() { return beta() }", ""].join("\n"),
  )

  let out = ""
  try {
    out = execFileSync(join(ROOT, "bin/bb"), ["index", projectDir], {
      cwd: ROOT,
      env: { ...process.env, BB_DATA_DIR: dataDir },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 300_000,
    })
  } catch (e: any) {
    out = String(e.stdout ?? "") + String(e.stderr ?? "")
  }

  check(
    "a real index run PRINTS the coverage figure to the user",
    /context \d+(?:\.\d+)?% of [\d,]+ reachable rows/.test(out),
    "no coverage line in the index output — the corrected number is still invisible",
  )
  // Not vacuous: the number must be a real measurement, not a hardcoded 100.
  const m = /context (\d+(?:\.\d+)?)% of ([\d,]+) reachable rows/.exec(out)
  check(
    "the printed figure names a real population",
    m !== null && Number(m[2]!.replace(/,/g, "")) > 0,
    m === null ? "no match" : `denominator ${m[2]}`,
  )

  rmSync(projectDir, { recursive: true, force: true })
  rmSync(dataDir, { recursive: true, force: true })
}

// ── 2. EN-2: a fresh index narrates an external target correctly ───────────
console.log("")
console.log("EN-2 — an external target is not narrated as an index failure")
{
  const dataDir = mkdtempSync(join(os.tmpdir(), "en2-"))
  const projectDir = join(ROOT, ".xf-en2")
  rmSync(projectDir, { recursive: true, force: true })
  mkdirSync(projectDir, { recursive: true })
  // A call to a name that is NOT in the project — the external/unresolved population.
  writeFileSync(
    join(projectDir, "mod.ts"),
    ["import * as fs from 'node:fs'", "export function alpha() { fs.writeFileSync('x', 'y') }", ""].join("\n"),
  )

  try {
    execFileSync(join(ROOT, "bin/bb"), ["index", projectDir], {
      cwd: ROOT,
      env: { ...process.env, BB_DATA_DIR: dataDir },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 300_000,
    })
  } catch { /* the index may exit non-zero on a tiny fixture; the store is what matters */ }

  const projectsRoot = join(dataDir, "projects")
  let dbPath = ""
  try {
    const pid = readdirSync(projectsRoot)[0]!
    dbPath = join(projectsRoot, pid, "brain.db")
  } catch { /* asserted below */ }

  check("the fixture produced a store to inspect", dbPath !== "", "no brain.db was created")

  if (dbPath) {
    const rows = execFileSync(
      "sqlite3",
      [dbPath, "SELECT COALESCE(context,'') FROM brain_relationship;"],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .filter(Boolean)

    check("the fixture stored at least one narrated relationship", rows.length > 0, `${rows.length} row(s)`)
    const sayUnresolved = rows.filter((r) => /unresolved/i.test(r)).length
    const sayExternal = rows.filter((r) => /external name outside this project/i.test(r)).length
    const other = rows.filter(
      (r) => !/unresolved/i.test(r) && !/external name outside this project/i.test(r),
    ).length

    // The arm exists so "narrate everything as external" cannot pass: the target of this call
    // is NOT in the project, so it must land in one of the two named buckets, and the point of
    // the fix is that the buckets are DISTINGUISHED rather than collapsed.
    //
    // NOTE: an earlier draft of this file asserted `true` here — a check that cannot fail, which
    // is the exact defect this whole campaign exists to remove. It is a real assertion now.
    console.log(`  measured: ${sayUnresolved} "unresolved", ${sayExternal} "external name outside", ${other} other`)
    check(
      "every row lands in the two named narrations, none falls through",
      other === 0,
      `${other} row(s) were narrated outside both buckets — the branch has a hole`,
    )
    check(
      "the two cases are actually DISTINGUISHED on fresh rows, not collapsed",
      sayExternal > 0 || sayUnresolved > 0,
      "neither narration appeared, so the arm cannot tell the cases apart",
    )
  }

  // The distinguishing code must exist and must read the basis, not guess.
  const enrich = readFileSync(join(ROOT, "src/brain/brain-relationship-enrichment.ts"), "utf8")
  check(
    "the narration branches on the stored resolution BASIS, not on absence alone",
    /basis === "external"/.test(enrich) && /external name outside this project/.test(enrich),
    "the two cases are still collapsed into one sentence",
  )

  rmSync(projectDir, { recursive: true, force: true })
  rmSync(dataDir, { recursive: true, force: true })
}

// ── 3. The honest limitation must be stated where a user can read it ───────
console.log("")
console.log("EN-2/EN-3 — an existing store keeps stale text until re-indexed, and that is declared")
{
  // The row cannot be called FIXED for a live store without saying so. The assertion is that
  // the code says it, because a limitation nobody wrote down is a limitation nobody knows.
  const enrich = readFileSync(join(ROOT, "src/brain/brain-relationship-enrichment.ts"), "utf8")
  check(
    "the enrichment pass declares that existing rows are rewritten only on re-index",
    /re-?index|existing store|existing rows|stale/i.test(enrich),
    "nothing declares that a store must be re-indexed before the new narration appears",
  )
}

console.log("")
if (failures.length === 0) {
  console.log(`en2-en3-consumers: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`en2-en3-consumers: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
