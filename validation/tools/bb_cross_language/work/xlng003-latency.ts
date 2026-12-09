// validation/tools/bb_cross_language/work/xlng003-latency.ts
//
// XLNG-003 red-first/green-after proof. The defect: `bb_cross_language` took
// 91-120 s per call because `boundaryGapDeclaration` ran a project-wide
// `SCAN r` over all 980,916 relationship rows to answer a question about ONE
// symbol name.
//
// This gate measures three things and can fail on each:
//   1. the OLD statement (kept verbatim here as the red baseline) vs the NEW
//      one — the shipped query is read out of the handler source, so this gate
//      cannot drift from the code it certifies;
//   2. ROW-SET EQUALITY on a symbol with a NON-ZERO count, so a fast wrong
//      answer fails;
//   3. end-to-end handler latency through `createToolHandlers`, which is what
//      the tool actually costs a caller.
//
// READ-ONLY: opens the reference store `mode=ro` and never writes.
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/xlng003-latency.ts

import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const HANDLER = join(ROOT, "src", "mcp", "tools", "bb_cross_language", "handler.ts")
const DB_PATH = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const PID = "7baab08fedaf7aa67a927f3908243a282e890c15"

let checks = 0
let passed = 0
const failures: string[] = []
const check = (label: string, ok: boolean, detail = "") => {
  checks++
  if (ok) passed++
  else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// The pre-fix statement, kept verbatim as the RED baseline. It is the one that
// `EXPLAIN QUERY PLAN` shows starting with `SCAN r`.
const OLD_SQL = `SELECT COUNT(*) AS c
           FROM brain_relationship r
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_file sf   ON sf.id = ss.file_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file tf   ON tf.id = ts.file_id
          WHERE r.project_id = ?
            AND (ss.name = ? OR ts.name = ?)
            AND COALESCE(r.is_cross_language, 0) = 0
            AND sf.language IS NOT NULL AND tf.language IS NOT NULL
            AND sf.language <> tf.language`

// ── the shipped query, read out of the handler so the gate cannot certify a
//    statement the product no longer runs ───────────────────────────────────
const source = readFileSync(HANDLER, "utf8")
const start = source.indexOf("WITH copies(id) AS (")
const end = source.indexOf("`", start)
if (start < 0 || end < 0) {
  console.log("  FAIL: the symbol-scoped statement is not in handler.ts — cannot certify it")
  process.exit(1)
}
const NEW_SQL = source.slice(start, end).trim()
check("S1: the shipped statement is symbol-scoped (resolves copy ids first)", NEW_SQL.includes("FROM brain_symbol WHERE project_id = ? AND name = ?"), "no id resolution found")
check("S2: and it no longer filters on a joined name (the SCAN r shape)", !NEW_SQL.includes("ss.name = ? OR ts.name = ?"), "the old name predicate is still present")

const db = new Database(DB_PATH, { readonly: true, fileMustExist: true })

// ── 2 · query plans: the defect is the plan, not the wall clock ─────────────
// NOTE: EXPLAIN QUERY PLAN over UNBOUND `?` parameters can pick a different
// plan than the same statement at runtime — SQLite does not know the project id
// and may seek where it would otherwise scan. The plans are therefore taken
// with the parameters BOUND to real values, which is the plan the tool runs.
const planOf = (sql: string, params: any[]) =>
  (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as any[])
    .map((r) => String(r.detail ?? ""))
    .join(" | ")
const oldPlan = planOf(OLD_SQL, [PID, "AnalyticsDashboard", "AnalyticsDashboard"])
const newPlan = planOf(NEW_SQL, [PID, "AnalyticsDashboard"])
check("Q1: the OLD statement has no index it can start from (a full table scan)", /SCAN r\b|SCAN ss\b|SCAN tf\b/.test(oldPlan), `plan=${oldPlan}`)
check(
  "Q2: the NEW statement starts from the per-project name index and seeks both directions",
  /SEARCH brain_symbol USING INDEX brain_sym_proj_name(_type)?_idx/.test(newPlan) &&
    /brain_rel_(proj_)?(source|target)/.test(newPlan),
  `plan=${newPlan}`,
)
check(
  "Q3: and the NEW statement never scans the relationship table itself",
  !/SCAN r\b/.test(newPlan),
  `plan=${newPlan}`,
)

// ── 3 · row-set equality on a symbol with a NON-ZERO answer ────────────────
// `AnalyticsDashboard` is the highest-count boundary symbol on this store.
const SYMBOL = "AnalyticsDashboard"
const oldCount = Number((db.prepare(OLD_SQL).get(PID, SYMBOL, SYMBOL) as any)?.c ?? 0)
const newCount = Number((db.prepare(NEW_SQL).get(PID, SYMBOL) as any)?.c ?? 0)
check("E1: the equivalence symbol has a non-zero answer (a zero would prove nothing)", oldCount > 0, `old=${oldCount}`)
check("E2: the rewrite returns the SAME count as the statement it replaces", oldCount === newCount, `old=${oldCount} new=${newCount}`)

// A second, independent symbol and the empty-name case, so equality is not one
// lucky row set.
for (const sym of ["main", "ViewsChart", "zzzNoSuchSymbolXyz"]) {
  const o = Number((db.prepare(OLD_SQL).get(PID, sym, sym) as any)?.c ?? 0)
  const n = Number((db.prepare(NEW_SQL).get(PID, sym) as any)?.c ?? 0)
  check(`E3: '${sym}' agrees (${o})`, o === n, `old=${o} new=${n}`)
}

// ── 4 · the measured cost, both statements ─────────────────────────────────
const timeIt = (sql: string, params: any[], reps = 3) => {
  const stmt = db.prepare(sql)
  stmt.get(...params) // warm
  const t0 = process.hrtime.bigint()
  for (let i = 0; i < reps; i++) stmt.get(...params)
  return Number(process.hrtime.bigint() - t0) / 1e6 / reps
}
const oldMs = timeIt(OLD_SQL, [PID, SYMBOL, SYMBOL], 1)
const newMs = timeIt(NEW_SQL, [PID, SYMBOL], 5)
console.log(`  measured: OLD ${oldMs.toFixed(1)} ms  →  NEW ${newMs.toFixed(1)} ms`)
check("T1: the rewrite is at least 10x faster on the same question", newMs * 10 < oldMs, `old=${oldMs.toFixed(1)}ms new=${newMs.toFixed(1)}ms`)
db.close()

// ── 5 · end-to-end handler latency (what a caller pays) ────────────────────
process.env.BB_NO_AUTO_REFRESH = "1"
const { createToolHandlers } = await import(join(ROOT, "src", "mcp", "tool-handlers.ts"))
const handlers: any = createToolHandlers()
const ask = async (symbol: string) => {
  const t0 = process.hrtime.bigint()
  const r = await handlers.bb_cross_language({ symbol }, { projectId: PID, projectPath: "/x" })
  const ms = Number(process.hrtime.bigint() - t0) / 1e6
  const text = r?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* a refusal is text, not JSON */ }
  return { ms, parsed, text }
}
const dash = await ask("AnalyticsDashboard")
console.log(`  handler end-to-end ('AnalyticsDashboard'): ${dash.ms.toFixed(0)} ms`)
check(
  "H1: the handler answers a symbol that HAS boundary edges",
  dash.parsed?.unmechanisedBoundaryEdges === oldCount,
  `unmechanised=${dash.parsed?.unmechanisedBoundaryEdges} expected=${oldCount}`,
)
check("H2: end-to-end handler latency is under 10 s (was 91-120 s)", dash.ms < 10_000, `ms=${dash.ms.toFixed(0)}`)
// A symbol that EXISTS in this store but has no boundary edges — that was the
// WORST case before (49.5 s of scan to answer "0").
const absent = await ask("main")
check("H3: a symbol with no boundary edges is answered fast too", absent.ms < 10_000, `ms=${absent.ms.toFixed(0)}`)
check(
  "H4: and it still declares its zero (the answer did not get faster by getting dumber)",
  absent.parsed?.unmechanisedBoundaryEdges === 0,
  `unmechanised=${absent.parsed?.unmechanisedBoundaryEdges} (a "not found" refusal here would mean the probe symbol vanished)`,
)

console.log(`\nXLNG-003 latency: ${passed}/${checks} checks passed`)
if (failures.length > 0) {
  console.log(`XLNG-003: RED — ${failures.length} failing check(s)`)
  process.exit(1)
}
console.log("XLNG-003: GREEN")
