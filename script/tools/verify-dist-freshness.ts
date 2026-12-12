// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the build-freshness precondition for any gate that executes
//   `bin/bb` (and therefore `dist/`, a compiled artifact) instead of the source.
// WHICH TOOL IT SERVES — systemic (SYS-022), i.e. every gate, not one tool.
// WHERE ITS EVIDENCE LIVES — printed to stdout; exit 0 = dist is not older than src.
//
// WHY IT EXISTS — SYS-022, found independently from both ends on 2026-12-11.
//   `bin/bb` imports `dist/cli/index.js`. `dist/` is NOT tracked by git, is rebuilt
//   only when someone remembers, and therefore nothing in `git status` or `git diff`
//   ever mentions its age. A gate that shells out to `bin/bb` has a subject that is
//   the LAST BUILD, not the tree a lane just edited.
//
//   Proven twice, from opposite directions:
//     · sec-lead's new coverage gate drove `bin/bb`; a concurrent rebuild left the
//       previous code in `dist/` and a PLANTED MUTANT PASSED ALL 15 CHECKS.
//     · The Lead preserved a lane's stranded work, ran `bb_patterns`, read a genuine
//       cost line, and committed the source — which at that instant held a gateway
//       MUTANT, because the runtime output came from a build older than the mutant.
//
//   Both are one fact: a green gate cannot distinguish "the tree is right" from
//   "the build predates the change". The fix is not to convert 38 gates; it is to
//   make a stale build a LOUD REFUSAL rather than a silent false green.
//
// Usage (call this at the top of any gate that executes bin/bb):
//   npx tsx script/tools/verify-dist-freshness.ts          # exit 0 fresh / 1 stale
//   npx tsx script/tools/verify-dist-freshness.ts --print  # same, always exit 0
//
// Deliberate limit: this compares MTIMES. A rebuild that produced identical bytes is
// reported fresh, which is correct for the question being asked (is the artifact at
// least as new as its inputs?). A DEEPER check would hash every chunk against a
// rebuild, which costs a full build and would defeat the purpose of a precondition.

import { statSync, readdirSync, existsSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../..")
const DIST_ENTRY = path.join(ROOT, "dist/cli/index.js")
const SRC_DIRS = ["src", "script/tool-docs/curation"]

/** Every file under the given directories, recursively. */
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
      walk(full, out)
    } else if (/\.(ts|mts|cts|json)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

if (!existsSync(DIST_ENTRY)) {
  console.error("DIST FRESHNESS: FAIL — dist/cli/index.js does not exist, so any gate that runs `bin/bb` would measure nothing.")
  console.error("  Build it first: npx tsup")
  process.exit(process.argv.includes("--print") ? 0 : 1)
}

const distTime = statSync(DIST_ENTRY).mtimeMs

// The NEWEST input file, not the oldest: the build is stale if ANY source it should
// contain was written after it. Using the oldest would declare almost everything
// stale and train people to ignore the check.
let newest: { file: string; ms: number } | null = null
for (const dir of SRC_DIRS) {
  for (const file of walk(path.join(ROOT, dir))) {
    const ms = statSync(file).mtimeMs
    if (!newest || ms > newest.ms) newest = { file, ms }
  }
}

if (!newest) {
  console.error("DIST FRESHNESS: FAIL — could not enumerate source files, so freshness is UNKNOWN. Unknown is not fresh.")
  process.exit(process.argv.includes("--print") ? 0 : 1)
}

const drifted = newest.ms > distTime
const ageMin = Math.round((newest.ms - distTime) / 60000)

if (drifted) {
  console.error("DIST FRESHNESS: STALE — a gate that runs `bin/bb` would test the PREVIOUS build, not the tree under test.")
  console.error(`  newest source : ${path.relative(ROOT, newest.file)}`)
  console.error(`  source mtime  : ${new Date(newest.ms).toISOString()}`)
  console.error(`  dist mtime    : ${new Date(distTime).toISOString()}  (source is ${ageMin} min newer)`)
  console.error("")
  console.error("  This is SYS-022. A planted mutant can pass a gate measuring a stale build.")
  console.error("  Either rebuild (npx tsup) so the gate tests what you just changed, or")
  console.error("  drive the source directly (npx tsx src/cli/index.ts) as sec-lead's")
  console.error("  coverage gate does.")
  process.exit(process.argv.includes("--print") ? 0 : 1)
}

console.log(
  `DIST FRESHNESS: PASS — dist is at least as new as every source input (${path.relative(ROOT, newest.file)} is the newest).`,
)
process.exit(0)
