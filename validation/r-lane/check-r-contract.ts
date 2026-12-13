/**
 * R CONTRACT CHECK — does the R-source population partition exactly, and does GAP equal gapSql()?
 *
 * WHY THIS IS TYPESCRIPT AND NOT SQL IN A SHELL SCRIPT.
 *
 * The first version of this checker (round 10) hand-rolled the bucket predicate as
 * `bindingPolicy LIKE 'refused-%'`. A falsification fixture caught it immediately: a row carrying
 * `terminal-local-binding` — a STANDALONE by-design policy the taxonomy deliberately recognises —
 * fell through to GAP. That is the precise defect `binding-policy-taxonomy.ts` was written to end,
 * and I reproduced it by restating the rule in a second language instead of calling the one owner.
 *
 * So this file IMPORTS `byDesignPolicySql`, `declaredExternalSql` and `gapSql` from the taxonomy and
 * interpolates them. There is no second spelling of the rule to drift.
 *
 * WHAT IT PROVES, and what it refuses to assert:
 *
 *   1. edges = resolved + external + by_design + GAP, exactly, on R-SOURCE rows.
 *   2. GAP by this classifier == GAP by `gapSql()`. Two independent definitions agreeing is the
 *      cross-check; if they differ, one of them is wrong and the report must say so rather than
 *      pick the friendlier number.
 *   3. A ZERO-ROW store is reported as a zero-row store. It never prints a rate. `--require-rows`
 *      makes an empty population a FAILURE rather than a vacuous pass, because "the contract closes
 *      over 0 edges" is the confident-clean-zero this campaign keeps catching.
 *
 * Usage:
 *   npx tsx validation/r-lane/check-r-contract.ts <store.db> [--require-rows] [--json]
 */
import Database from "better-sqlite3"
import {
  byDesignPolicySql,
  declaredExternalSql,
  gapSql,
} from "../../src/ast/binding-policy-taxonomy"

const args = process.argv.slice(2)
const dbPath = args.find((a) => !a.startsWith("--"))
const requireRows = args.includes("--require-rows")
const asJson = args.includes("--json")

if (!dbPath) {
  console.error("usage: check-r-contract.ts <store.db> [--require-rows] [--json]")
  process.exit(2)
}

const db = new Database(dbPath, { readonly: true })

// R-SOURCE rows only: the same scope the verifier uses. A row with a NULL source is a FILE-LEVEL
// row and belongs to no language line by source, so it is counted separately below rather than
// folded in (folding it in would inflate R the way `unattributedRowsSql` warns about).
const R_SCOPE = `
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file  sf ON sf.id = ss.file_id
 WHERE lower(COALESCE(sf.language,'')) = 'r'
`

const EXTERNAL = declaredExternalSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const BY_DESIGN = byDesignPolicySql("json_extract(r.metadata, '$.bindingPolicy')")
const GAP = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

// Disjoint bucketing. Order is load-bearing: a resolved row is resolved whatever else it carries,
// then external (its own column, never by_design — see the taxonomy header), then by_design, else GAP.
const bucketSql = `
  SELECT
    SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
    SUM(CASE WHEN r.target_symbol_id IS NULL AND ${EXTERNAL} THEN 1 ELSE 0 END) AS external,
    SUM(CASE WHEN r.target_symbol_id IS NULL AND NOT ${EXTERNAL} AND ${BY_DESIGN} THEN 1 ELSE 0 END) AS by_design,
    SUM(CASE WHEN r.target_symbol_id IS NULL AND NOT ${EXTERNAL} AND NOT ${BY_DESIGN} THEN 1 ELSE 0 END) AS gap,
    COUNT(*) AS total
  ${R_SCOPE}
`
const b = db.prepare(bucketSql).get() as {
  resolved: number | null
  external: number | null
  by_design: number | null
  gap: number | null
  total: number | null
}

// The independent definition. `gapSql()` is POSITIVE (every key absent), so a null cannot defeat it
// the way `NOT (nullable)` could.
//
// IT MUST BE SCOPED TO UNRESOLVED ROWS. `gapSql()` answers "does this row carry any of the keys that
// would bucket it elsewhere" — it says NOTHING about whether the row BOUND. Left unscoped it also
// counts every resolved row that happens to carry no policy, which is most of them. My first version
// of this check made exactly that mistake and reported `classifier 7286 vs gapSql 7294`; the 8-row
// difference was precisely the 8 resolved rows. That was a defect in the CHECKER, not in `gapSql()`,
// and it is recorded here so a future reader does not go looking for a taxonomy bug that is not there.
const gapSqlCount = (
  db.prepare(`SELECT COUNT(*) AS c ${R_SCOPE} AND r.target_symbol_id IS NULL AND ${GAP}`).get() as {
    c: number
  }
).c

const fileLevel = (
  db
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship r
        WHERE r.source_symbol_id IS NULL AND r.id LIKE '%:rel:file:%'`,
    )
    .get() as { c: number }
).c

db.close()

const total = Number(b.total ?? 0)
const resolved = Number(b.resolved ?? 0)
const external = Number(b.external ?? 0)
const byDesign = Number(b.by_design ?? 0)
const gap = Number(b.gap ?? 0)
const sums = resolved + external + byDesign + gap

const checks: Array<{ name: string; pass: boolean; detail: string }> = []
checks.push({
  name: "partition is exact (resolved+external+by_design+GAP === total)",
  pass: sums === total,
  detail: `${resolved}+${external}+${byDesign}+${gap} = ${sums} vs total ${total}`,
})
checks.push({
  name: "classifier GAP === gapSql() GAP (two definitions agree)",
  pass: gap === gapSqlCount,
  detail: `classifier ${gap} vs gapSql ${gapSqlCount}`,
})
if (requireRows) {
  checks.push({
    name: "population is NON-EMPTY (a 0-row store may not be reported as passing)",
    pass: total > 0,
    detail: `total edges ${total}`,
  })
}

const passed = checks.every((c) => c.pass)

if (asJson) {
  console.log(
    JSON.stringify(
      { db: dbPath, buckets: { resolved, external, byDesign, gap, total }, fileLevelRows: fileLevel, gapSqlCount, checks, passed },
      null,
      2,
    ),
  )
} else {
  console.log(`store: ${dbPath}`)
  console.log(`  R-source edges : ${total}`)
  console.log(`  resolved       : ${resolved}`)
  console.log(`  external       : ${external}`)
  console.log(`  by_design      : ${byDesign}`)
  console.log(`  GAP            : ${gap}`)
  console.log(`  (file-level rows, not in an R language line: ${fileLevel})`)
  console.log("")
  for (const c of checks) console.log(`  ${c.pass ? "PASS" : "FAIL"}  ${c.name}  [${c.detail}]`)
  console.log("")
  if (total === 0) {
    console.log("  NOTE: 0 R-source edges. NO RATE MAY BE REPORTED FROM THIS STORE.")
  } else {
    const denom = resolved + gap
    console.log(
      `  internal coverage = resolved/(resolved+GAP) = ${resolved}/${denom} = ${
        denom ? ((resolved / denom) * 100).toFixed(2) : "n/a"
      }%`,
    )
  }
  console.log(`\nCONTRACT: ${passed ? "PASS" : "FAIL"}`)
}

process.exit(passed ? 0 : 1)
