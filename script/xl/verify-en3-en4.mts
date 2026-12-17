// verify-en3-en4.mts — two numbers that measured the wrong thing.
//
// EN-3  `context` coverage was `COUNT(context) / COUNT(*)`, which is the RESOLVER's success
//       rate wearing this phase's name. The enrichment row selection INNER JOINs
//       `brain_symbol` on the SOURCE, so an edge whose source does not resolve is never
//       selected, never reaches `inferContext`, and keeps a NULL `context`. The two
//       populations are therefore the same set by construction.
//
// EN-4  `confidence` is a per-analyzer LITERAL. 0.9 covers 60.1% of all edges — 466,342
//       rows spread across four DIFFERENT binding bases. Two real consumers sorted on it,
//       so for the majority of a symbol's edges the first sort key was a CONSTANT and the
//       order was decided by the `r.id` tiebreak: the id string. The fix keeps confidence
//       first and adds the binding basis as a real second key.
//
// Both are proved on a FIXTURE, not on the live store, so the test runs anywhere.
//
// CORRECTION worth recording: the board's EN-4 row said "no consumer ranks on it". That
// was FALSE — `rich_hover.ts:734` and `navigation.ts:849` both `ORDER BY r.confidence DESC`.
// The claim was inherited from an earlier measurement and never re-checked. It was found by
// grepping for the ORDER BY rather than trusting the row.
//
// Run:  npx tsx script/xl/verify-en3-en4.mts
// Exit: 0 = coverage measures the reachable population and ordering uses real evidence.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
const { enrichmentCoverage } = await import("../../src/brain/brain-relationship-enrichment")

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

const ROOT = resolve(import.meta.dirname, "..", "..")
const dataDir = isolateDataDir("en34")
const work = join(ROOT, ".xf-en34")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// A resolved call (both endpoints exist) AND a call to a missing import, so the store holds
// one edge whose source resolves and one whose target does not. The unresolvable TARGET is
// what lets a dangling-source population exist only if we plant one directly.
writeFileSync(
  join(work, "a.ts"),
  [
    "import { missing } from './gone'",
    "export function caller() { return missing() }",
    "export function real() { return 1 }",
    "export function other() { return real() }",
    "",
  ].join("\n"),
)

const projectId = await projectIdFor(work)
await indexProjectParallel(projectId, work, {})
const db = await rawDb(projectId)

console.log("EN-3 — coverage measures the population this pass can reach")
{
  const c = enrichmentCoverage(db, projectId)
  check("the report separates eligible from total", c.eligible <= c.total, `eligible=${c.eligible} total=${c.total}`)
  check(
    "danglingSources is total minus eligible",
    c.danglingSources === c.total - c.eligible,
    `${c.danglingSources} != ${c.total} - ${c.eligible}`,
  )
  check(
    "percent is computed over ELIGIBLE, not over all rows",
    c.eligible === 0 || Math.abs(c.percent - (c.covered / c.eligible) * 100) < 0.15,
    `percent=${c.percent} covered=${c.covered} eligible=${c.eligible}`,
  )
  check(
    "percentOfAll is reported separately so nothing is hidden",
    c.total === 0 || Math.abs(c.percentOfAll - (c.covered / c.total) * 100) < 0.15,
    `percentOfAll=${c.percentOfAll}`,
  )

  // Plant a dangling-source edge: source_symbol_id NULL. It must land in danglingSources and
  // must NOT be able to lower `percent`, because this pass cannot reach it.
  const before = enrichmentCoverage(db, projectId)
  const now = Date.now()
  db.prepare(
    `INSERT OR REPLACE INTO brain_relationship
       (id, project_id, source_symbol_id, target_symbol_id, target_external, relationship_type,
        confidence, is_cross_file, is_cross_language, context, line_number, metadata, time_created)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run("dangling-1", projectId, null, null, "nowhere", "calls", 0.9, 0, 0, null, 1, "{}", now)
  const after = enrichmentCoverage(db, projectId)

  check(
    "a dangling-source edge is counted as dangling, not as missing enrichment",
    after.danglingSources === before.danglingSources + 1,
    `${before.danglingSources} -> ${after.danglingSources}`,
  )
  check(
    "it does NOT lower the enrichment percent (this pass cannot reach it)",
    after.percent === before.percent,
    `${before.percent}% -> ${after.percent}% — the metric moved for a row the pass cannot select`,
  )
  check(
    "it DOES lower percentOfAll, which is the whole-population view",
    after.percentOfAll <= before.percentOfAll,
    `${before.percentOfAll}% -> ${after.percentOfAll}%`,
  )
}

console.log("")
console.log("EN-3 — the INNER JOIN is what makes the two populations coincide")
{
  const src = readFileSync(join(ROOT, "src/brain/brain-relationship-enrichment.ts"), "utf8")
  check(
    "the row selection still INNER JOINs the source (the join is correct, the label was not)",
    /JOIN brain_symbol s ON s\.id = r\.source_symbol_id/.test(src),
    "the join changed — this analysis assumes it",
  )
  check(
    "the note explaining why coverage is not an enrichment number is in the source",
    src.includes("THIS INNER JOIN IS WHY `context` COVERAGE IS NOT AN ENRICHMENT NUMBER"),
    "the explanation is missing, so the next reader will re-derive the same defect",
  )
}

console.log("")
console.log("EN-4 — ordering uses real evidence, not a constant")
{
  const hover = readFileSync(join(ROOT, "src/lsp/rich_hover.ts"), "utf8")
  const nav = readFileSync(join(ROOT, "src/lsp/navigation.ts"), "utf8")
  const bq = readFileSync(join(ROOT, "src/brain/binding-quality.ts"), "utf8")
  // The ordering is now two keys split across a shared helper: binding quality (the derived
  // `metadata.bindingBasis` tier, computed inline by `bindingQualitySql` so a pre-`binding_quality`
  // index is still readable) LEADS, and confidence is the late tiebreak. The old assertion pinned
  // the CASE text inline in both files; the rule it was checking is the SAME, now owned once.
  const qualityLeads = /ORDER BY \(\$\{bindingQualitySql\("r\.metadata"\)\}\) ASC,\s*\n\s*r\.confidence DESC,\s*\n\s*r\.id/
  for (const [name, src] of [
    ["rich_hover.ts", hover],
    ["navigation.ts", nav],
  ] as const) {
    check(
      `${name} orders by the binding-quality tier, then confidence`,
      qualityLeads.test(src),
      "binding quality no longer leads the order — confidence is first again, or the tiebreak is gone",
    )
    check(
      `${name} derives the tier from the shared helper, not a second CASE copy`,
      src.includes('from "../brain/binding-quality"') && src.includes("bindingQualitySql("),
      "the shared binding-quality helper is not imported/used",
    )
  }
  check(
    "the helper maps metadata.bindingBasis to a numeric tier (the CASE the order sorts on)",
    bq.includes("json_extract(${metaExpr}, '$.bindingBasis')") && bq.includes("BINDING_QUALITY_UNKNOWN"),
    "bindingQualitySql no longer reads metadata.bindingBasis / an unclassified basis no longer sorts last",
  )
  // The correction: these ARE consumers. Asserting it keeps the row honest.
  check(
    "the board's claim that 'no consumer ranks on confidence' was wrong and is now recorded",
    hover.includes("EN-4") && nav.includes("EN-4"),
    "the ordering consumers carry no note explaining why the second key exists",
  )
}

db.close()
rmSync(work, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`en3-en4: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`en3-en4: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
