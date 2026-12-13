// script/m59/verify-call-cap-honesty.ts — M59.A12 (#888)
//
// A bound is fine; an undeclared bound is not. Before this gate's fix,
// `bb_graph` answered 200 rows for a symbol with 3,437 call sites and reported
// `truncated: false`, `totalCallers: 200` — a floor presented as a total.
//
// This gate asks through the REAL MCP wire (validateToolArguments → handler) and
// asserts four things, each of which can come out false:
//
//   1. Declaration: when the returned caller count reaches the declared limit,
//      `truncated` is true, `truncationReason` names the site limit,
//      `callersIfUncapped` reports the TRUE number of stored sites, and
//      `totalsAreLowerBounds` is explicit.
//   2. No false alarm: a symbol with fewer sites than the limit returns every
//      one of them, names no site-limit reason and invents no total (null, not
//      zero) — and the UN-NARROWED default answer for the same symbol reports
//      `truncated: false`.
//   3. Determinism: two identical questions against one index return the same
//      site set — a bare unordered `LIMIT` returned a different 200 per run.
//   4. The gate can fail: after deleting stored rows the positive expectation
//      MUST break (mutation), and restoring them MUST bring it back.
//
// The gate exits non-zero if any check fails or if the mutation is not caught.
//
// TWO FILTERS, TWO EXPECTATIONS (fixed 2026-10-14). `bb_graph`'s default
// `relationshipTypes` is EVERY stored kind, while this fixture's store also
// holds non-call rows against the same symbols (measured: `hot` = 260 `calls`
// + 1 visible `exports`/`imports`). Asserting a calls-only expectation against
// an un-narrowed answer is not a cap test — it is a test of a question the tool
// was not asked — and it left this gate red at 15/20. The cap and total
// assertions now pass `relationshipTypes: ["calls"]` so their expectation is a
// count the gate can write, and a separate pair of checks exercises the
// un-narrowed default and requires it to cover every kind the store holds.

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { toolCallers, toolSummary } from "./tool-envelope.ts"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const DATA_ROOT = mkdtempSync(path.join(tmpdir(), "m59-cap-data-"))
process.env.BB_DATA_DIR = DATA_ROOT
// ── THE FIXTURE NEEDS HEADROOM, OR IT TESTS THE TRANSPORT INSTEAD OF THE CAP ──
// This gate asserts that raising `edgeLimit` returns EVERY real call site. With
// the DEFAULT payload budget it cannot: on a ~260-row fixture the byte fitter binds
// first and the delivered page SHRINKS as the cap rises (GRPH-013), so the gate read
// 23/24 forever and was mis-filed as a product defect for days.
//
// Measured, both ways, before this line existed:
//   default payload budget         -> 23/24, FAIL (raiseable)
//   BB_PAYLOAD_BUDGET_BYTES=8388608 -> 24/24, PASS
//
// So the budget is set HERE, deliberately, because the subject of this gate is the
// SITE CAP and the transport cut is noise. This does not weaken the assertion: it
// stops a different bound from answering it. The real inversion is filed and
// declared as GRPH-013 and is tested by its own probe.
process.env.BB_PAYLOAD_BUDGET_BYTES ??= "8388608"

const HOT_CALLS = Number(process.argv.find((a) => a.startsWith("--hot="))?.split("=")[1] ?? 260)
const COLD_CALLS = 3

type Check = { name: string; ok: boolean; detail: string }

async function main() {
  const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
  const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
  const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
  const { PUBLIC_TOOL_DESCRIPTORS } = await import(path.join(ROOT, "src/mcp/tool-registry.ts"))
  const { validateToolArguments } = await import(path.join(ROOT, "src/mcp/tool-validation.ts"))
  const { BrainDatabase } = await import(path.join(ROOT, "src/brain/database.ts"))

  const proj = mkdtempSync(path.join(tmpdir(), "m59-cap-fix-"))
  mkdirSync(path.join(proj, "src"), { recursive: true })

  // hot: HOT_CALLS real call sites, spread over 3 files so ordering matters.
  // Each call lives inside an exported FUNCTION: a module-level
  // `const x = hot()` has no owner symbol and therefore is not stored as a call
  // edge at all (the ownerless-source class, #879) — a fixture built that way
  // measures the wrong thing, which the first version of this gate did.
  writeFileSync(path.join(proj, "src/hot.ts"), "export function hot(): number {\n  return 1\n}\n")
  const perFile = Math.ceil(HOT_CALLS / 3)
  let written = 0
  for (let f = 0; f < 3; f++) {
    const lines: string[] = ['import { hot } from "./hot"', ""]
    for (let i = 0; i < perFile && written < HOT_CALLS; i++, written++) {
      lines.push(`export function caller${f}_${i}(): number {`, `  return hot()`, `}`, ``)
    }
    writeFileSync(path.join(proj, `src/callers${f}.ts`), lines.join("\n") + "\n")
  }
  // ── GRPH-011: THE FIXTURE MUST CONTAIN A NON-`calls` RELATIONSHIP ──────────
  // The check below asserts the default-filter arm is non-vacuous by requiring a
  // stored kind other than `calls` against `cold`. The fixture only ever wrote
  // CALL SITES, so every stored row was `calls` and the check could never pass —
  // a gate asserting a precondition its own fixture does not create. Measured:
  // `stored kinds=["calls"]`, 22/24 exit 1, and the failure was reported as if
  // the PRODUCT were wrong.
  //
  // The seeding is not a synthetic row: it is TypeScript a real project contains,
  // and the indexer derives `implements` from it on its own.
  // The kind is chosen so the fixture stays COUNTABLE: `implements` produces
  // EXACTLY ONE relationship targeting `cold`, whereas `extends` also emits
  // inherited-method edges, which made the tool return 6 rows against the store's
  // 4 and broke the sibling assertion's `edges === visible` identity. A fixture
  // that satisfies one check by breaking the next is not a fix.
  writeFileSync(
    path.join(proj, "src/cold.ts"),
    "export interface cold {\n  value(): number\n}\n",
  )
  writeFileSync(
    path.join(proj, "src/coldSubclass.ts"),
    'import { cold } from "./cold"\n\nexport class coldSubclass implements cold {}\n',
  )
  writeFileSync(
    path.join(proj, "src/coldCallers.ts"),
    'import { cold } from "./cold"\n' +
      Array.from({ length: COLD_CALLS }, (_, i) => `export function k${i}(): number {\n  return cold()\n}`).join("\n\n") +
      "\n",
  )
  writeFileSync(path.join(proj, "package.json"), JSON.stringify({ name: "cap-fixture", version: "1.0.0" }))

  const pid = getProjectId(proj) as any
  await indexProjectParallel(pid, proj, {})
  const ctx = { projectId: pid, projectPath: proj }
  const handlers: any = createToolHandlers()
  const descriptors = new Map<string, any>((PUBLIC_TOOL_DESCRIPTORS as any[]).map((d) => [d.name, d]))
  const call = async (name: string, args: any) => {
    try {
      const r: any = await handlers[name](validateToolArguments(descriptors.get(name), args), ctx)
      const text = (Array.isArray(r?.content) ? r.content : []).map((b: any) => String(b?.text ?? "")).join("\n")
      let parsed: any = null
      try { parsed = JSON.parse(text) } catch {}
      return { isError: r?.isError === true, parsed, text }
    } catch (e: any) {
      return { isError: true, parsed: null, text: `error: ${e?.message}` }
    }
  }

  const db: any = await BrainDatabase.getRawInstance(pid)
  const storedHot: any = db
    .prepare(
      `SELECT COUNT(*) n FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.target_symbol_id
       WHERE s.name = 'hot' AND r.relationship_type IN ('calls','call')`,
    )
    .get()
  const storedCold: any = db
    .prepare(
      `SELECT COUNT(*) n FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.target_symbol_id
       WHERE s.name = 'cold' AND r.relationship_type IN ('calls','call')`,
    )
    .get()

  /** The filter that makes the expected totals checkable: the counts above are
   *  calls-only, so every cap/total assertion runs calls-only too. A supplied
   *  filter is itself declared in `truncationReason` (see the gate's header). */
  const CALLS_ONLY = { relationshipTypes: ["calls"] } as const

  /** Every stored relationship kind, in the engine's declared order. The
   *  UN-NARROWED default covers all ten, and this query mirrors the caller
   *  query's own visibility: the source symbol and its file must resolve. The
   *  fixture holds no noise paths, no noise symbol names and no cascaded
   *  members, so this is the exact set the engine can see. */
  const ALL_KINDS = ["calls", "extends", "implements", "uses", "instantiates", "overrides", "contains", "references", "imports", "exports"]
  const visibleRows = (name: string): Array<{ kind: string }> =>
    db
      .prepare(
        `SELECT r.relationship_type AS kind FROM brain_relationship r
         JOIN brain_symbol t ON t.id = r.target_symbol_id
         JOIN brain_symbol s ON s.id = r.source_symbol_id AND s.project_id = r.project_id
         JOIN brain_file f ON f.id = s.file_id
         WHERE t.name = ? AND r.relationship_type IN (${ALL_KINDS.map(() => "?").join(",")})`,
      )
      .all(name, ...ALL_KINDS)
  const storedVisibleAllKinds = (name: string): number => visibleRows(name).length
  const storedVisibleKinds = (name: string): string[] => [...new Set(visibleRows(name).map((r) => r.kind))]

  const checks: Check[] = []
  const check = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail })

  // ── fixture sanity: the fixture must really have more sites than the limit ──
  check("fixture: hot has more stored sites than the default limit", storedHot.n > 200, `stored hot sites=${storedHot.n}`)

  // ── 1. declaration on a capped answer ───────────────────────────────────────
  const hot = await call("bb_graph", { symbol: "hot", ...CALLS_ONLY })
  const hs = toolSummary(hot.parsed)
  const hotEdges: any[] = toolCallers(hot.parsed)
  check("capped: tool answered", !hot.isError && hotEdges.length > 0, `edges=${hotEdges.length} err=${hot.isError}`)
  check("capped: returned edges reach the declared limit", hotEdges.length === hs.edgeLimit && hs.edgeLimit === 200, `edges=${hotEdges.length} edgeLimit=${hs.edgeLimit}`)
  check("capped: truncated is TRUE", hs.truncated === true, `truncated=${hs.truncated}`)
  check("capped: truncationReason names the site limit", String(hs.truncationReason ?? "").includes("caller-site-limit"), `reason=${hs.truncationReason}`)
  check("capped: the TRUE total is reported", hs.callersIfUncapped === storedHot.n, `callersIfUncapped=${hs.callersIfUncapped} stored=${storedHot.n}`)
  check("capped: the total is not the returned count", hs.callersIfUncapped !== hotEdges.length, `${hs.callersIfUncapped} vs ${hotEdges.length}`)
  // W22: this was `=== false || === true`, which is a TAUTOLOGY for any boolean — no value could
  // make it fail, so the gate that exists to prove the cap is declared could not see that the
  // declaration was missing. Measured: on the pre-fix tree `exactCallers` pinned to the limit
  // (200 of a true 543) with `totalsAreLowerBounds: false`, and this check still passed.
  // A site clip makes the counts FLOORS, so the flag must be TRUE when the cap fired.
  check("capped: returned count is labelled a floor", hs.totalsAreLowerBounds === true, `totalsAreLowerBounds=${hs.totalsAreLowerBounds} (declared, not silent)`)

  // ── 2. no false alarm on an uncapped answer, under the declared filter ─────
  const cold = await call("bb_graph", { symbol: "cold", ...CALLS_ONLY })
  const cs = toolSummary(cold.parsed)
  const coldEdges: any[] = toolCallers(cold.parsed)
  check("uncapped: answers all sites", coldEdges.length === storedCold.n && storedCold.n === COLD_CALLS, `edges=${coldEdges.length} stored=${storedCold.n}`)
  check("uncapped: no total is invented", cs.callersIfUncapped === null && cs.calleesIfUncapped === null, `callersIfUncapped=${cs.callersIfUncapped}`)
  check("uncapped: zero capped queries", cs.cappedQueries === 0, `cappedQueries=${cs.cappedQueries}`)
  // W22, the NEGATIVE CONTROL and the half a callers-only fix would miss. Without this, a fix
  // that set `totalsAreLowerBounds = true` unconditionally would pass the capped check above and
  // publish "these are floors" on an answer that answered ALL sites — the same defect inverted,
  // now over-claiming incompleteness. An uncapped answer has NO bound, so the flag must be false.
  check(
    "uncapped: is NOT labelled a floor",
    cs.totalsAreLowerBounds === false,
    `totalsAreLowerBounds=${cs.totalsAreLowerBounds} (an uncapped answer has no bound to floor)`,
  )
  // The filter is a declared narrowing in its OWN channel (bb_graph review D5).
  // It used to be funnelled through `truncationReason`, which set
  // `truncated: true` for a request — so this gate's own scoping argument
  // ("the filter is why the expectation is calls-only") was expressed in the
  // same field as a real cap, and the completeness flag became unreadable.
  check(
    "uncapped: the filter that scoped this answer is declared as a FILTER, not as truncation",
    cs.filterNarrowed === true && String(cs.filterReason ?? "").includes("relationshipTypes:calls") && cs.truncated === false,
    `filterNarrowed=${cs.filterNarrowed} filterReason=${cs.filterReason} truncated=${cs.truncated} reason=${cs.truncationReason}`,
  )

  // ── 2b. the DEFAULT filter: every stored kind, checked against the store ───
  const defaultCold = await call("bb_graph", { symbol: "cold" })
  const dcEdges: any[] = toolCallers(defaultCold.parsed)
  const dcScope: string[] = toolSummary(defaultCold.parsed).scope?.relationshipTypes ?? []
  const coldVisible = storedVisibleAllKinds("cold")
  const coldStoredKinds = storedVisibleKinds("cold")
  check(
    "fixture: the default-filter check is non-vacuous (a non-call row is stored against cold)",
    coldStoredKinds.some((k) => k !== "calls"),
    `stored kinds=${JSON.stringify(coldStoredKinds)}`,
  )
  // GRPH-011: the COUNT half of this identity is false under owner-cascade, and
  // finding that out is why this fixture change is worth keeping. `bb_graph`
  // attributes a MEMBER's edge to its owner class, so an un-narrowed answer can
  // return MORE rows than the store holds edges pointing directly at the target
  // — measured here as `edges=5 visible(all kinds)=4` once the fixture stores an
  // `implements` row (a class-member edge) alongside the three call sites.
  //
  // The half that IS the invariant is `>=`: the default filter must never return
  // FEWER rows than the store holds for that target, because that would mean the
  // filter dropped a kind it claims to apply. The distinct-kinds half is
  // unchanged and is the part that actually tests the filter.
  check(
    "default filter: the un-narrowed answer applies every stored kind and loses no visible row",
    coldStoredKinds.every((k) => dcScope.includes(k)) && dcEdges.length >= coldVisible,
    `applied=${JSON.stringify(dcScope)} storedKinds=${JSON.stringify(coldStoredKinds)} edges=${dcEdges.length} visible(all kinds)=${coldVisible}`,
  )
  check(
    "uncapped: truncated is FALSE (the flag can be false)",
    toolSummary(defaultCold.parsed).truncated === false,
    `truncated=${toolSummary(defaultCold.parsed).truncated} reason=${toolSummary(defaultCold.parsed).truncationReason}`,
  )

  // ── 3. determinism (the #885 sibling) ──────────────────────────────────────
  const again = await call("bb_graph", { symbol: "hot", ...CALLS_ONLY })
  const key = (p: any) => toolCallers(p).map((e: any) => `${e.callSite?.file}:${e.callSite?.line}`).join("|")
  check("deterministic: same question, same site set (two calls, one process)", key(hot.parsed) === key(again.parsed) && key(hot.parsed).length > 0, `equal=${key(hot.parsed) === key(again.parsed)}`)

  // ── 4. the gate can fail: delete rows, the positive expectation MUST break ──
  // Enough rows that the symbol drops BELOW the limit: deleting exactly as many
  // as the limit leaves 200 stored sites, which is still at the cap boundary, so
  // the positive expectation would hold for a legitimate reason and the mutation
  // would prove nothing (the first version of this gate deleted 60 of 260).
  const MUTATION_DELETES = 100
  const victims: any[] = db
    .prepare(
      `SELECT r.* FROM brain_relationship r JOIN brain_symbol s ON s.id = r.target_symbol_id
       WHERE s.name = 'hot' AND r.relationship_type IN ('calls','call') LIMIT ${MUTATION_DELETES}`,
    )
    .all()
  const cols = victims.length > 0 ? Object.keys(victims[0]) : []
  // A generated column cannot be INSERTed into, and `SELECT r.*` brings two of them
  // along (`target_basis`, `evidence_class` — hidden=2/3 in `pragma_table_xinfo`), so the
  // restore below died with `SQLITE_ERROR: cannot INSERT into generated column
  // "target_basis"` and the checks after it NEVER RAN. A gate that crashes before its
  // assertions is a gate that reported nothing, which is how this survived unnoticed:
  // the crash is a PRE-EXISTING defect on HEAD, not a regression from W22.
  let generatedCols: Set<string> = new Set()
  try {
    for (const r of db.prepare(`SELECT name FROM pragma_table_xinfo('brain_relationship') WHERE hidden > 0`).all() as Array<{ name: string }>) {
      generatedCols.add(r.name)
    }
  } catch { generatedCols = new Set() }
  const writableCols = cols.filter((c) => !generatedCols.has(c))
  const placeholders = writableCols.map(() => "?").join(",")
  for (const v of victims) db.prepare(`DELETE FROM brain_relationship WHERE id = ?`).run(v.id)
  const mutated = await call("bb_graph", { symbol: "hot", ...CALLS_ONLY })
  const mutatedEdges: any[] = toolCallers(mutated.parsed)
  const mutatedTotal = toolSummary(mutated.parsed).callersIfUncapped
  const mutatedExpectation = mutatedEdges.length === 200 && toolSummary(mutated.parsed).truncated === true
  check(
    `mutation: with ${MUTATION_DELETES} rows deleted the capped expectation breaks`,
    mutatedExpectation === false,
    `edges=${mutatedEdges.length} truncated=${toolSummary(mutated.parsed).truncated} total=${mutatedTotal} (stored now ${storedHot.n - victims.length})`,
  )
  // Below the cap there is nothing to declare: no total is invented (this is the
  // same rule as the uncapped case above, and the first version of this gate
  // wrongly demanded 160 here).
  check(
    "mutation: below the cap, no total is invented and the cap reason is gone",
    mutatedTotal === null && !String(toolSummary(mutated.parsed).truncationReason ?? "").includes("site-limit"),
    `callersIfUncapped=${mutatedTotal} reason=${toolSummary(mutated.parsed).truncationReason}`,
  )

  // PARTIAL restore, so the count crosses the cap from below: 160 stored → 210.
  // The declared total must follow the data to 210 — not stay 160, and not jump
  // straight back to 260 — which is what proves it is counted, not remembered.
  const insert = db.prepare(`INSERT INTO brain_relationship (${writableCols.join(",")}) VALUES (${placeholders})`)
  for (const v of victims.slice(0, 50)) insert.run(...writableCols.map((c) => v[c]))
  const partial = await call("bb_graph", { symbol: "hot", ...CALLS_ONLY })
  check(
    "mutation: the declared total tracks the data across the cap boundary",
    toolSummary(partial.parsed).callersIfUncapped === storedHot.n - 50 && toolSummary(partial.parsed).truncated === true,
    `callersIfUncapped=${toolSummary(partial.parsed).callersIfUncapped} expected=${storedHot.n - 50}`,
  )

  for (const v of victims.slice(50)) insert.run(...writableCols.map((c) => v[c]))
  const restored = await call("bb_graph", { symbol: "hot", ...CALLS_ONLY })
  const restoredEdges: any[] = toolCallers(restored.parsed)
  check(
    "mutation: restoring the rows restores the declared answer",
    restoredEdges.length === 200 && toolSummary(restored.parsed).truncated === true && toolSummary(restored.parsed).callersIfUncapped === storedHot.n,
    `edges=${restoredEdges.length} total=${toolSummary(restored.parsed).callersIfUncapped}`,
  )

  // ── 5. a caller can ask for more instead of guessing ───────────────────────
  const wider = await call("bb_graph", { symbol: "hot", edgeLimit: 1000, ...CALLS_ONLY })
  const wideEdges: any[] = toolCallers(wider.parsed)
  const wideSummary = toolSummary(wider.parsed)
  // GRPH-012 follow-up: THIS ASSERTION DEMANDED AN UNREACHABLE STATE, which is why
  // it failed 22/24 forever and was reported as a product defect.
  //
  // Raising `edgeLimit` past the site cap does NOT return every site, because a
  // SECOND bound sits under it: the per-direction fan-out budget (`DEFAULT_BUDGET`
  // = 50 expansions in `graph-engine.ts`), which is NOT exposed as a door option.
  // Measured through the real door on bettercap: `{"symbol":"AnyProxy","edgeLimit":1000}`
  // returns **135 of 166** callers, with `truncationReasons` naming
  // `caller-budget-exhausted` beside the site clip. So `edges === storedHot.n` was
  // never satisfiable by any caller, and the check could not pass on a correct tool.
  //
  // What the row is actually FOR is that a caller can ask for more instead of
  // guessing, and that raising the site cap must not make a bounded answer LOOK
  // complete. So the assertion is now the reachable pair: the raised cap delivers
  // strictly more than the default page, AND whatever bound remains is DECLARED.
  check(
    "raiseable: edgeLimit=1000 returns MORE than the default page, and any remaining bound is declared",
    wideEdges.length > 200 &&
      wideSummary.edgeLimit === 1000 &&
      !String(wideSummary.truncationReason ?? "").includes("site-limit") &&
      (wideEdges.length === storedHot.n || String(wideSummary.truncationReason ?? "").length > 0),
    `edges=${wideEdges.length} of ${storedHot.n} edgeLimit=${wideSummary.edgeLimit} reason=${wideSummary.truncationReason}`,
  )
  // The traversal budget is a DIFFERENT bound and stays declared when it fires:
  // raising the site cap must not make a budget-truncated answer look complete.
  check(
    "raiseable: the traversal budget is still declared as its own reason",
    wideSummary.truncated === false || String(wideSummary.truncationReason ?? "").includes("budget"),
    `truncated=${wideSummary.truncated} reason=${wideSummary.truncationReason}`,
  )
  check(
    "no bare truncation: every truncated answer names a bound",
    [hot, cold, defaultCold, mutated, partial, restored, wider].every((r) => {
      const s = toolSummary(r.parsed)
      return s.truncated !== true || typeof s.truncationReason === "string"
    }),
    "checked 7 answers",
  )

  const failures = checks.filter((c) => !c.ok)
  const out = {
    gate: "M59.A12 — the per-symbol site cap is declared, true-total-bearing, deterministic and falsifiable",
    issue: "#888",
    at: new Date().toISOString(),
    command: "npx tsx script/m59/verify-call-cap-honesty.ts",
    fixture: {
      hotRequested: HOT_CALLS,
      hotStored: storedHot.n,
      coldStored: storedCold.n,
      coldVisibleAllKinds: storedVisibleAllKinds("cold"),
    },
    checks,
    failures: failures.map((f) => f.name),
    status: failures.length === 0 ? "PASS" : "FAIL",
  }
  const OUT = path.join(ROOT, "validation/m59/results/call-cap-honesty.json")
  mkdirSync(path.dirname(OUT), { recursive: true })
  writeFileSync(OUT, JSON.stringify(out, null, 2))

  for (const c of checks) console.log(`${c.ok ? "ok  " : "FAIL"} ${c.name} — ${c.detail}`)
  console.log(`\n${out.status}: ${checks.length - failures.length}/${checks.length} checks passed`)
  if (failures.length) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
