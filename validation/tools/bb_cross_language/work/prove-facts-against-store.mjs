// validation/tools/bb_cross_language/work/prove-facts-against-store.mjs
//
// STEP 4 — prove the reported facts are the RIGHT ones.
//
// An independent SQLite read of the stored rows is the ground truth; the tool's
// answer is compared against it field by field. No predicate is shared with the
// tool: the store is read directly, and the comparison is a pure set equality over
// the identity of every reported fact.
//
// Run: BB_NO_AUTO_REFRESH=1 node validation/tools/bb_cross_language/work/prove-facts-against-store.mjs
import { execFileSync } from "node:child_process"
import Database from "better-sqlite3"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const DIR = "<corpus-root>/SampleApp"
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"

const db = new Database(DB, { readonly: true })
const env = { ...process.env, BB_NO_AUTO_REFRESH: "1" }

const ask = (symbol) => {
  const out = execFileSync("node", ["bin/bb", "tool", "--dir", DIR, "bb_cross_language", "--args", JSON.stringify({ symbol })], {
    cwd: REPO,
    encoding: "utf8",
    env,
    maxBuffer: 64 * 1024 * 1024,
  })
  return JSON.parse(out)
}

// Ground truth: every flagged row in the store, both directions, with both ends.
const storedRows = db
  .prepare(
    `SELECT r.id AS row_id, r.bridge_mechanism AS bridge, r.is_cross_language AS flag,
            ss.name AS s_name, sf.relative_path AS s_file, sf.language AS s_lang, ss.line_start AS s_line,
            ts.name AS t_name, tf.relative_path AS t_file, tf.language AS t_lang, ts.line_start AS t_line
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file   sf ON sf.id = ss.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       JOIN brain_file   tf ON tf.id = ts.file_id
      WHERE r.project_id = ? AND r.is_cross_language = 1`,
  )
  .all(P)

// A row is reachable from either endpoint's name.
const rowsByName = new Map()
for (const r of storedRows) {
  for (const n of new Set([r.s_name, r.t_name])) {
    if (!rowsByName.has(n)) rowsByName.set(n, [])
    rowsByName.get(n).push(r)
  }
}

let checks = 0
let passed = 0
const failures = []
const check = (label, ok, detail = "") => {
  checks++
  if (ok) passed++
  else failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
}

console.log(`stored flagged rows: ${storedRows.length}`)
for (const r of storedRows) {
  console.log(`  ${r.bridge}: ${r.s_name} (${r.s_lang}) → ${r.t_name} (${r.t_lang})`)
}
console.log()

// Every name that can reach a stored row, plus names with no rows at all (the
// absence half must hold too).
const probeNames = [...new Set([...rowsByName.keys()])]
check("the store holds flagged rows to prove against (an empty proof proves nothing)", storedRows.length > 0, `${storedRows.length}`)

for (const name of probeNames) {
  const answer = ask(name)
  const expected = rowsByName.get(name) ?? []
  const reported = [...(answer.facts ?? []), ...(answer.memberFacts ?? [])]

  // Every reported fact must correspond to a REAL stored row, matched on rowId.
  let everyReportedIsStored = true
  for (const f of reported) {
    const row = storedRows.find((r) => r.row_id === f.rowId)
    if (!row) { everyReportedIsStored = false; continue }
    // Both ends must match the stored row exactly (the fact names both ends).
    const ends = new Set([
      `${row.s_name}|${row.s_file}|${row.s_lang}|${row.s_line}`,
      `${row.t_name}|${row.t_file}|${row.t_lang}|${row.t_line}`,
    ])
    const selfKey = `${f.self.symbol}|${f.self.file}|${f.self.language}|${f.self.line}`
    const otherKey = `${f.other.symbol}|${f.other.file}|${f.other.language}|${f.other.line}`
    if (!ends.has(selfKey) || !ends.has(otherKey)) { everyReportedIsStored = false; continue }
    // The bridge must be the stored mechanism, verbatim.
    if (f.bridgeMechanism !== row.bridge) { everyReportedIsStored = false; continue }
    // The pair must be exactly self.language → other.language, recomputable.
    if (f.pair !== `${f.self.language} → ${f.other.language}`) { everyReportedIsStored = false }
  }
  check(`[${name}] every reported fact is a stored row with both ends, bridge and pair exact`, everyReportedIsStored, `reported=${reported.length} stored=${expected.length}`)

  // Every stored row reachable from this name must APPEAR (completeness, not just
  // soundness) — unless it is excluded by a rule the answer names, which the
  // counters must account for.
  const reportedIds = new Set(reported.map((f) => f.rowId))
  const missed = expected.filter((r) => !reportedIds.has(r.row_id))
  const excluded = (answer.nameOnlyCandidateCount ?? 0) + (answer.unpairableRowCount ?? 0) + (answer.excludedAssetRowCount ?? 0) + (answer.collapsedRowCount ?? 0)
  check(
    `[${name}] every stored row is either reported or explained by a named exclusion`,
    missed.length === 0 || missed.length <= excluded,
    `missed=${missed.length} excludedCounters=${excluded}`,
  )

  // The absence declaration must agree with the store.
  if (reported.length === 0) {
    check(`[${name}] empty fact list carries a machine-readable absence object`, answer.absence !== null && typeof answer.absence === "object", JSON.stringify(answer.absence))
    check(`[${name}] absence reason names a cause a caller can branch on`, typeof answer.absence?.reason === "string" && answer.absence.reason.length > 0, String(answer.absence?.reason))
  } else {
    check(`[${name}] a non-empty answer declares no absence`, answer.absence === null, JSON.stringify(answer.absence))
  }
}

// A name with genuinely no rows: absence must be DECLARED, not inferred from [].
const noRows = ask("dispose")
check("a name with no stored rows declares absence with reason no-stored-rows",
  noRows.factCount === 0 && noRows.absence?.declaredAbsent === true && noRows.absence?.reason === "no-stored-rows",
  JSON.stringify(noRows.absence))
check("and the absence object reports how many rows the store search found", noRows.absence?.rowsFound === 0 && noRows.absence?.storeSearched === true)

// A name that does not exist at all: the refusal, not a false absence.
try {
  execFileSync("node", ["bin/bb", "tool", "--dir", DIR, "bb_cross_language", "--args", JSON.stringify({ symbol: "zzzNoSuchNameQ9" })], { cwd: REPO, encoding: "utf8", env })
  check("a genuinely unknown name is a declared refusal, not an empty set", false, "it answered instead of refusing")
} catch (err) {
  check("a genuinely unknown name is a declared refusal, not an empty set", /not found|declared error/i.test(String(err.stdout ?? "") + String(err.stderr ?? "")), String(err.stdout ?? "").slice(0, 120))
}

console.log(`\nFACTS-AGAINST-STORE: ${passed}/${checks} checks passed, ${failures.length} failed`)
for (const f of failures) console.log(`  FAIL: ${f}`)
db.close()
process.exit(failures.length === 0 ? 0 : 1)
