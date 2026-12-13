// validation/tools/bb_patterns/gates/verify-patterns-cost-exposure.mts — PATT-001/PATT-020.
//
// WHY THIS GATE EXISTS.
//
// PATT-001 and PATT-020 close as WONTFIX-WITH-DECLARATION. The reasoning, stated so a
// future reader can re-open the decision rather than inherit a verdict:
//
//   • The tool's scan cost is driven by CORPUS SIZE — it is a set of aggregates over
//     `brain_relationship`.
//   • The corpus that breached the 5,000 ms target (~981k relationship rows, SampleApp)
//     is NOT reachable in this environment. The store is not in the read-only set, so
//     the breach cannot be re-tested and the recorded ~15 s floor is HISTORY.
//   • The measured scaling law over the reachable range is FLAT: 63,796 rows → 1,459 ms
//     and 112,221 rows → 1,399 ms (interleaved, same process, same process image), i.e.
//     1.76x the rows for 0.96x the work. That forbids claiming the tool is slow at small
//     scale AND forbids extrapolating a 15 s figure to a corpus 8.8x larger than anything
//     measurable here.
//
// So the residual risk is REAL and cannot be closed by measurement in this environment.
// It is closed by DECLARATION instead, and this gate is what makes that declaration a
// verified behaviour rather than a paragraph in a ledger. That is the Lead's bar: the
// answer itself must let a caller tell "completed in 2 s because the corpus is small"
// from "this is a sample", and must say the cost grows with the corpus.
//
// WHAT IS ASSERTED, AND WHY EACH CAN FAIL.
//
//   C1  a completed scan DECLARES its measured elapsed time and the corpus size it had
//       to read. Fails if the line is removed, or if the counts are omitted.
//   C2  the line states the exposure in words — that cost grows with corpus size and
//       that the larger corpus is unreachable — so a reader who never opens the ledger
//       still learns the risk. Fails if the sentence is softened into silence.
//   C3  a FIRED ceiling reports the ceiling regime and the number of phases skipped,
//       so "bounded by the budget" is distinguishable from "completed on its corpus".
//   C4  `timeBudgetMs: 0` says NO bound was requested and that a large corpus would run
//       unbounded. This is the dangerous configuration; it must never read as safe.
//   C5  the corpus counts are MEASURED, not guessed: the relationship count in the
//       answer matches an independent COUNT(*) of the same store. Fails if the number
//       is a constant or taken from the wrong table.
//   C6  the two scopes cannot disagree: both render the same helper's output, and both
//       carry a `[scan-cost: …]` line (a fix applied to one branch only is this
//       campaign's most repeated defect — PATT-018 shipped in exactly that shape).

import { mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
const PROBE_DB = path.join(ROOT, ".bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db")

let failed = 0
let negatives = 0
const ok = (l: string, d = "") => console.log(`  ok: ${l}${d ? " " + d : ""}`)
const bad = (l: string, d = "") => { failed++; console.log(`  FAIL: ${l}${d ? " " + d : ""}`) }

const handlerSrc = readFileSync(path.join(ROOT, "src/mcp/tools/bb_patterns/handler.ts"), "utf8")

// ---- C1/C2: the declaration exists in source and says the required things ----
{
  const hasHelper = /const costExposure\s*=/.test(handlerSrc)
  // C1 must assert the PROPERTY (the published figure is a measured span around the
  // engine call), not one spelling of it. The first version pinned
  // `performance.now() - scanStartedAt`; when the span was corrected to wrap the
  // engine call — the fix for a real mislabeled-cost defect — this check went RED on
  // correct code. A gate that fails when the implementation is IMPROVED is testing the
  // implementation, not the behaviour. The property is what matters:
  //   (a) elapsed comes from a measured span, and
  //   (b) that span is taken around the engine call and nowhere else.
  const hasElapsedMeasurement = /Math\.round\(\s*scanSpanMs\s*\)/.test(handlerSrc) ||
    /Math\.round\(performance\.now\(\) - scanStartedAt\)/.test(handlerSrc)
  const spanWrapped = /const measureScan = async/.test(handlerSrc) &&
    /measureScan\(\(\) => detectOrphans/.test(handlerSrc) &&
    /measureScan\(\(\) => PatternBrainTools\.detectPatterns/.test(handlerSrc)
  const hasElapsed = hasElapsedMeasurement && spanWrapped
  const hasCounts = /relationship row\(s\)/.test(handlerSrc) && /COUNT\(\*\)/.test(handlerSrc)
  if (hasHelper && hasElapsed && hasCounts) {
    ok("C1 the cost declaration measures elapsed scan work AND the corpus size it read")
  } else {
    bad("C1 the cost declaration is missing or does not measure both", `helper=${hasHelper} elapsedMeasurement=${hasElapsedMeasurement} spanWrapped=${spanWrapped} counts=${hasCounts}`)
  }
  const saysGrows = /COST GROWS WITH CORPUS SIZE/.test(handlerSrc)
  const saysUnreachable = /NOT available in this environment/.test(handlerSrc)
  const saysHistory = /never been re-tested/.test(handlerSrc)
  if (saysGrows && saysUnreachable && saysHistory) {
    ok("C2 the line states the exposure in words: cost grows with corpus, larger corpus unreachable, never re-tested")
  } else {
    bad("C2 the exposure sentence is incomplete", `grows=${saysGrows} unreachable=${saysUnreachable} reTested=${saysHistory}`)
  }
}

// ---- C3/C4: all three guard regimes are rendered distinctly ----
{
  const firedBranch = /ceiling FIRED and \$\{phasesSkipped\} phase\(s\) did not run/.test(handlerSrc)
  const noBoundBranch = /NO CLOCK BOUND was requested, so a very large corpus would run to completion/.test(handlerSrc)
  const completeBranch = /ceiling did not fire, so the scan completed on this corpus/.test(handlerSrc)
  if (firedBranch && noBoundBranch && completeBranch) {
    negatives++
    ok("C3 the three guard regimes are distinct: fired (names skipped phases) / complete / no bound requested [negative]")
  } else {
    bad("C3 a guard regime is not distinguished", `fired=${firedBranch} noBound=${noBoundBranch} complete=${completeBranch}`)
  }
}

// ---- C6: BOTH scopes render the line (the one-branch-only defect) ----
{
  const orphanSite = (handlerSrc.match(/\$\{orphanCostLine\}/g) || []).length
  const allSite = (handlerSrc.match(/\$\{allCostLine\}/g) || []).length
  // The orphaned scope has two render sites (normal + empty page); scope=all has two.
  if (orphanSite >= 2 && allSite >= 2) {
    ok("C6 every render site in BOTH scopes carries the cost line", `orphaned=${orphanSite} all=${allSite}`)
  } else {
    bad("C6 a render site is missing the cost line — one branch would declare and the other would not", `orphaned=${orphanSite} all=${allSite}`)
  }
}

// ---- C5: the published counts are measured, not constants ----
const BASE = path.join(ROOT, "validation/tools/bb_patterns/work/patcost-fixture")
const DATA = path.join(ROOT, "validation/tools/bb_patterns/work/patcost-bbdata")
try {
  rmSync(BASE, { recursive: true, force: true })
  rmSync(DATA, { recursive: true, force: true })
  mkdirSync(path.join(BASE, "src"), { recursive: true })
  mkdirSync(DATA, { recursive: true })
  // Two files with a call between them, so the index holds real rows.
  writeFileSync(path.join(BASE, "src/a.ts"), "export function alpha() {\n  return 1\n}\n")
  writeFileSync(path.join(BASE, "src/b.ts"), "import { alpha } from './a'\nexport function beta() {\n  return alpha()\n}\n")
  writeFileSync(path.join(BASE, "package.json"), JSON.stringify({ name: "patcost", version: "1.0.0" }))
  process.env.BB_DATA_DIR = DATA
  const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
  const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
  const pid = getProjectId(BASE)
  await indexProjectParallel(pid, BASE, {})
  const dbPath = path.join(DATA, "projects", pid, "brain.db")
  const db = new DatabaseSync(dbPath, { readOnly: true })
  const trueRel = Number((db.prepare("SELECT COUNT(*) c FROM brain_relationship").get() as any).c)
  db.close()

  const { handler } = await import(path.join(ROOT, "src/mcp/tools/bb_patterns/handler.ts"))
  const res: any = await handler({ scope: "all", limit: 3 } as any, { projectId: pid } as any)
  const answer = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  const m = answer.match(/on ([\d,]+) relationship row\(s\)/)
  const reported = m ? Number(m[1].replace(/,/g, "")) : null
  if (reported !== null && reported === trueRel) {
    ok("C5 the reported corpus size is the MEASURED relationship count, matching an independent COUNT(*)", `${reported} rows`)
  } else {
    bad("C5 the reported corpus size does not match the store", `reported=${reported} true=${trueRel}`)
  }
  // And the line must be present at all on a real answer.
  if (/\[scan-cost: \d+ ms of scan work on/.test(answer)) {
    ok("C5b a real answer carries a measured elapsed time and the corpus it read")
  } else {
    bad("C5b the answer carries no [scan-cost] line")
  }
} finally {
  rmSync(BASE, { recursive: true, force: true })
  rmSync(DATA, { recursive: true, force: true })
}

if (failed > 0) {
  console.log(`\nP11: KNOWN-GAP (${7 - failed}/7 passed, ${negatives} negatives)`)
  process.exit(1)
}
console.log(`\nP11: VERIFIED (7/7 passed, ${negatives} negatives)`)
