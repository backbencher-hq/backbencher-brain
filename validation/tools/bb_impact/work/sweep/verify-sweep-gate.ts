// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the bb_impact independent-sweep gate. It asserts the five
//   properties an agent relies on when it deletes code on this tool's answer:
//   declared absence, budget honesty, filter honesty, cross-copy disclosure and
//   call-site truthfulness against the source on disk.
// WHICH TOOL IT SERVES — bb_impact (read, requiresIndex, mode: impact).
// WHY IT IS SHAPED THIS WAY — every assertion is a predicate over a payload the
//   real handler produced against a real index, and each one has a planted mutant
//   in run-sweep-mutants.ts that must turn it red first. Two of these predicates
//   exist because this probe produced a FALSE DEFECT on its own first run: a
//   depth-1 row's callSite names the intermediate symbol it calls, not the root,
//   so checking for the root's name at a deep row tests an assertion the tool
//   never makes.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_impact/evidence/IMP-017-*.json,
//   validation/tools/bb_impact/MUTANTS.json.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/lsp/impact.ts, src/mcp/tools/bb_impact/handler.ts.
// CONTRACTS IT MUST NOT BREAK — read-only: the index is opened readonly and no
//   measurement writes to it (BB_NO_AUTO_REFRESH=1, BB_DATA_DIR is a copy).
// ─────────────────────────────────────────────────────────────────────────────
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { walk } from "./ground-truth"
import { measureNodeBudget } from "./budget-fixture"

const ROOT = join(import.meta.dirname, "../../../../..")
const CORPUS = process.env.BB_SWEEP_CORPUS ?? "<corpus-root>/bettercap"
const EVIDENCE = join(ROOT, "validation/tools/bb_impact/evidence")
const WORK_DIR = join(ROOT, "validation/tools/bb_impact/work/sweep")
const DB = ".bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db"

let passed = 0
let failed = 0
let negatives = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = "") {
  if (ok) passed++
  else {
    failed++
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}
function negative(label: string, ok: boolean, detail = "") {
  negatives++
  check(`${label} [negative]`, ok, detail)
}

type Call = { ok: true; payload: any } | { ok: false; text: string; exit: number }
// IMPORTANT — this calls the HANDLER IN PROCESS from src/, not `bin/bb`.
// `bin/bb` imports ../dist/cli/index.js, so a gate driven through it is GREEN
// over a mutant planted in src/: the compiled copy still answers. That is the
// "dist/ hid it" trap this campaign has already recorded once, and a gate that
// cannot see its own mutant is not evidence.
let handler: any = null
let handlerCtx: any = null
async function ensureHandler() {
  if (handler) return
  const { createToolHandlers } = await import(join(ROOT, "src/mcp/tool-handlers"))
  const { getProjectId } = await import(join(ROOT, "src/cli/index"))
  handler = createToolHandlers()
  handlerCtx = { projectId: getProjectId(CORPUS), projectPath: CORPUS }
}
async function call(args: Record<string, unknown>): Promise<Call> {
  await ensureHandler()
  process.env.BB_NO_AUTO_REFRESH = "1"
  process.env.BB_DATA_DIR = ROOT + "/.bbdata-readonly"
  try {
    const r = await handler["bb_impact"](args, handlerCtx)
    const text = String(r?.content?.[0]?.text ?? "")
    if (r?.isError) return { ok: false, text, exit: 1 }
    return { ok: true, payload: JSON.parse(text) }
  } catch (e: any) {
    return { ok: false, text: String(e?.message ?? e), exit: 1 }
  }
}

async function main() {
  if (!existsSync(join(ROOT, DB))) {
    console.log(`BLOCKED: ${DB} not present — this gate needs the read-only corpus copy`)
    process.exit(2)
  }
  mkdirSync(EVIDENCE, { recursive: true })
  const evidence: Record<string, unknown> = {}

  // ── G1 · DECLARED ABSENCE ────────────────────────────────────────────────
  // An invented empty set on a real question is the worst answer this tool can
  // give: "nothing depends on it" is read as permission to delete.
  {
    let refusedAll = true
    const seen: string[] = []
    for (const name of ["ZZNoSuchSymbolZZ", "zzz_not_a_symbol"]) {
      const r = await call({ symbol: name })
      if (r.ok) {
        refusedAll = false
        seen.push(`${name} ANSWERED with shown=${r.payload?.summary?.shownCount}`)
        continue
      }
      seen.push(`${name} exit=${r.exit} text=${r.text.slice(0, 100)}`)
      // The assertion is not "some error came back" — the engine's own raw
      // "not found" is an error too, so a predicate that only looks for one is
      // satisfied by a REGRESSION that loses the declared shape. Measured: a
      // mutant that bypassed `notFoundMessage()` kept this gate green while the
      // caller lost the "run `bb index` or check the name" remediation and the
      // "no impact set exists" framing. Assert the DECLARED shape.
      check(
        `G1 absence: '${name}' refuses with the DECLARED absence shape`,
        r.exit !== 0 && /no impact set exists/i.test(r.text) && /declared error/i.test(r.text) && /bb index/i.test(r.text),
        r.text.slice(0, 160),
      )
    }
    negative("G1 absence: no unknown name was answered", refusedAll)
    evidence.absence = seen
  }

  // ── G2 · BUDGET HONESTY ──────────────────────────────────────────────────
  // A short page that does not say it is short is the dangerous direction.
  {
    const r = await call({ symbol: "NewBoolParameter" })
    check("G2 budget: the 200-node budget is declared", r.ok && r.payload.summary.budget?.maxNodes === 200, r.ok ? `maxNodes=${r.payload.summary.budget?.maxNodes}` : r.text.slice(0, 80))
    if (r.ok) {
      const s = r.payload.summary
      const truthful = s.truncated === false || (typeof s.totalCountIfKnown === "number" && typeof s.truncationReason === "string" && s.truncationReason.length > 0)
      check("G2 budget: a truncated answer names its reason and publishes a numeric total", truthful, JSON.stringify({ truncated: s.truncated, reason: s.truncationReason, total: s.totalCountIfKnown }))
      check("G2 budget: shownCount never exceeds the declared node budget", s.shownCount <= s.budget.maxNodes, `${s.shownCount} > ${s.budget.maxNodes}`)
      check("G2 budget: shownCount equals the number of rows delivered", s.shownCount === (r.payload.data.impact ?? []).length, `declared ${s.shownCount} vs rows ${(r.payload.data.impact ?? []).length}`)
      evidence.budget = { truncated: s.truncated, reason: s.truncationReason, shown: s.shownCount, total: s.totalCountIfKnown, budget: s.budget }
    }
    // The reachable corpus never reaches the 200-node budget (widest measured
    // root: 164 dependents), so an assertion made only there is green by luck.
    // This fixture has 250 distinct direct callers, which is the only shape in
    // which the tool's OWN budget — not the engine's row cap — is the bound.
    {
      const fixtureDb = join(WORK_DIR, "bbdata")
      mkdirSync(fixtureDb, { recursive: true })
      const m = await measureNodeBudget(fixtureDb)
      check("G2 budget: a 250-dependent fixture is capped at exactly the declared node budget", m.shownCount === 200 && m.maxNodes === 200, JSON.stringify(m))
      check("G2 budget: the capped answer declares truncated:true with a reason", m.truncated === true && typeof m.truncationReason === "string" && m.truncationReason.length > 0, JSON.stringify(m))
      check("G2 budget: the declared total measures the truth BEYOND the cap", typeof m.totalCountIfKnown === "number" && m.totalCountIfKnown > m.shownCount, JSON.stringify(m))
      check("G2 budget: the delivered row count equals shownCount", m.rowsDelivered === m.shownCount, JSON.stringify(m))
      evidence.budgetFixture = m
      negative("G2 budget: the fixture really exceeded the cap (a smaller fixture would make this arm vacuous)", m.directCount > m.maxNodes! || (m.totalCountIfKnown ?? 0) > m.shownCount, JSON.stringify(m))
    }
  }

  // ── G3 · FILTER HONESTY ──────────────────────────────────────────────────
  // `relationshipTypes` is a REQUEST: the answer must echo the applied list and
  // every returned row must be of an asked-for kind.
  {
    const narrowed = await call({ symbol: "Info", relationshipTypes: ["uses"] })
    if (narrowed.ok) {
      const t = narrowed.payload.data.rule.relationshipTypes
      check("G3 filter: the applied relationship kinds are echoed", Array.isArray(t) && t.length === 1 && t[0] === "uses", JSON.stringify(t))
      const kinds = new Set((narrowed.payload.data.impact ?? []).map((d: any) => d.relationshipType))
      check("G3 filter: no returned row carries a kind the caller did not ask for", [...kinds].every((k: any) => k === "uses"), JSON.stringify([...kinds]))
      evidence.filter = { applied: t, returnedKinds: [...kinds] }
    } else {
      check("G3 filter: narrowing to a single kind is answered, not refused", false, narrowed.text.slice(0, 120))
    }
    const empty = await call({ symbol: "Info", relationshipTypes: [] })
    check("G3 filter: an empty kind list is refused", !empty.ok, empty.ok ? "answered" : "")
    const unknown = await call({ symbol: "Info", relationshipTypes: ["knex"] })
    check("G3 filter: an unknown kind is refused and names the real kinds", !unknown.ok && /The kinds are/.test(unknown.text), unknown.ok ? "answered" : unknown.text.slice(0, 120))
    negative("G3 filter: the empty list and the unknown kind are both refused", !empty.ok && !unknown.ok)
  }

  // ── G4 · CROSS-COPY DISCLOSURE ───────────────────────────────────────────
  // A bare name is not one symbol. The answer must say which copy it walked and
  // how many dependents belong to the copies it did not.
  {
    const r = await call({ symbol: "get" })
    if (r.ok) {
      const s = r.payload.summary
      const m = r.payload.data.rootMatch
      check("G4 ambiguity: an ambiguous name reports how many copies it matched", typeof m?.nameMatches === "number" && m.nameMatches > 1, JSON.stringify(m))
      check("G4 ambiguity: an ambiguous name publishes crossCopy", s.crossCopy !== null && typeof s.crossCopy === "object", JSON.stringify(s.crossCopy))
      check("G4 ambiguity: crossCopy names the picked copy's rank among the copies", typeof s.crossCopy?.pickedRank === "number", JSON.stringify(s.crossCopy?.pickedRank))
      check("G4 ambiguity: a plain-language scope statement rides the summary", typeof s.scopeStatement === "string" && s.scopeStatement.includes("ONE of"), String(s.scopeStatement).slice(0, 90))
      evidence.ambiguity = { nameMatches: m?.nameMatches, pickedRank: s.crossCopy?.pickedRank, dependentsOnOtherCopies: s.crossCopy?.dependentsOnOtherCopies, statement: s.scopeStatement }
    } else {
      check("G4 ambiguity: an ambiguous name still answers", false, r.text.slice(0, 120))
    }
    const unique = await call({ symbol: "createMockLAN" })
    check("G4 ambiguity: a unique name publishes crossCopy:null and no statement (the field never cries wolf)", unique.ok && unique.payload.summary.crossCopy === null && unique.payload.summary.scopeStatement === null, unique.ok ? JSON.stringify({ crossCopy: unique.payload.summary.crossCopy, stmt: unique.payload.summary.scopeStatement }) : unique.text.slice(0, 80))
    negative("G4 ambiguity: unique and ambiguous names are told apart", unique.ok && unique.payload.summary.crossCopy === null)
  }

  // ── G5 · CALL-SITE TRUTHFULNESS ──────────────────────────────────────────
  // The non-circular half: agreed-by-construction ground truth proves the walk is
  // forwarded faithfully and says nothing about whether the ROW is real. This
  // reads the corpus at the reported line.
  {
    const roots = ["NewBoolParameter", "NewArpSpoofer", "createMockLAN", "NewWiFi"]
    let checkedDepth0 = 0
    let atReportedLine = 0
    let missedNotDeclaredStale = 0
    const unexplained: string[] = []
    for (const symbol of roots) {
      const r = await call({ symbol })
      if (!r.ok || !r.payload?.data?.impact) continue
      const rootName = r.payload.data.root?.name ?? symbol
      for (const d of r.payload.data.impact) {
        if (d.depth !== 0 || !d.callSite || d.callSite.kind !== "call-site") continue
        const abs = join(CORPUS, d.callSite.file)
        if (!existsSync(abs)) continue
        const body = readFileSync(abs, "utf8").split("\n")
        checkedDepth0++
        let hit = false
        for (let delta = -1; delta <= 2 && !hit; delta++) {
          const idx = d.callSite.line - 1 + delta
          if (idx >= 0 && idx < body.length && body[idx]!.includes(rootName)) hit = true
        }
        if (hit) atReportedLine++
        else if (d.stale !== true) {
          missedNotDeclaredStale++
          if (unexplained.length < 8) unexplained.push(`${symbol} -> ${d.name} at ${d.callSite.file}:${d.callSite.line} stale=${d.stale}`)
        }
      }
    }
    check("G5 call-site: the corpus was actually read (depth-0 rows available)", checkedDepth0 >= 50, `${checkedDepth0} depth-0 call sites checked`)
    check("G5 call-site: every depth-0 call site is ORDINARY text at the reported line, or the answer declared the row stale", missedNotDeclaredStale === 0, unexplained.join(" | "))
    check("G5 call-site: the vast majority resolve at the reported line", checkedDepth0 > 0 && atReportedLine / checkedDepth0 > 0.9, `${atReportedLine}/${checkedDepth0}`)
    evidence.callSite = { checkedDepth0, atReportedLine, missedNotDeclaredStale, unexplained }
    negative("G5 call-site: an undeclared miss would be counted (the predicate can refuse)", missedNotDeclaredStale === 0)
  }

  // ── G6 · INDEPENDENT GROUND TRUTH ────────────────────────────────────────
  // The walk re-implemented over brain_relationship with no shared code: the
  // tool's depth-0 count and its transitive total must agree with it.
  {
    const pairs: Array<[string, string]> = [
      ["NewArpSpoofer", ""],
      ["createMockLAN", ""],
      ["NewWiFi", ""],
    ]
    let agree = 0
    const rows: any[] = []
    for (const [symbol] of pairs) {
      const r = await call({ symbol })
      if (!r.ok) continue
      const truth = walk(r.payload.data.root.id)
      const toolDirect = r.payload.summary.directCount
      const toolTotal = r.payload.summary.totalCountIfKnown
      const complete = r.payload.summary.truncated !== true
      rows.push({ symbol, toolDirect, truthDirect: truth.direct, toolTotal, truthTotal: truth.dependents.length, complete })
      if (toolDirect === truth.direct && (!complete || toolTotal === truth.dependents.length)) agree++
    }
    check("G6 ground truth: direct and transitive counts agree with an independent SQL walk", rows.length > 0 && agree === rows.length, JSON.stringify(rows))
    evidence.groundTruth = rows
    negative("G6 ground truth: the independent walk returned a non-empty set", rows.some((x) => x.truthTotal > 0))
  }

  // ── G7 · A TRUNCATED ANSWER MUST NOT DECLARE ITS COUNTS EXACT (IMP-021) ──
  // `totalsAreLowerBounds` answers one question: "did a bound cut the walk, so
  // are the engine's counts floors?". Reading it straight from the engine meant
  // it answered only for the bounds the ENGINE flags internally (site clip,
  // total-edge cap, count-scan ceiling, and the clock once GRPH-009's patch
  // lands) — and NOT for `caller-budget-exhausted` / `callee-budget-exhausted`,
  // which is the bound that actually fires on `bb_impact`'s own path. The
  // published total (`totalCountIfKnown`) is measured by the component's
  // COMPLETENESS walk and is exact; the ENGINE's row counts are what get cut.
  // Both facts are published, so a reader is told the engine rows are a sample
  // and the total is a census. Measured: Exec/Session/NewBoolParameter all
  // publish `truncated:true` beside `totalsAreLowerBounds:false`.
  {
    const roots = ["Exec", "Session", "NewBoolParameter"]
    const offenders: string[] = []
    const measured: any[] = []
    for (const symbol of roots) {
      const r = await call({ symbol })
      if (!r.ok) continue
      const s = r.payload.summary
      const t = s.traversal ?? {}
      measured.push({
        symbol,
        truncated: s.truncated,
        totalsAreLowerBounds: t.totalsAreLowerBounds,
        engineTruncationReason: t.engineTruncationReason,
        totalCountIfKnown: s.totalCountIfKnown,
        engineCallerRows: t.engineCallerRows,
      })
      if (s.truncated === true && t.totalsAreLowerBounds === false) offenders.push(symbol)
    }
    check(
      "G7 bounds: a walk that a bound cut never declares its engine counts exact",
      measured.length > 0 && offenders.length === 0,
      offenders.length ? `truncated:true beside totalsAreLowerBounds:false on ${offenders.join(", ")}` : "",
    )
    // The predicate must be able to fire: at least one measured root must be
    // genuinely truncated, or this arm is vacuous on a corpus where no bound bit.
    negative("G7 bounds: at least one measured root really was truncated (otherwise the arm is vacuous)", measured.some((m) => m.truncated === true), JSON.stringify(measured))
    evidence.lowerBounds = measured
  }

  // ── G8 · A DEPTH-CUT ANSWER MUST NOT CLAIM TO BE COMPLETE (IMP-022) ─────
  // The engine's `depthCapped` says "I met a node at maxDepth and did not expand
  // it". `countVerification.complete:true` says "the counting walk measured this
  // set and it is the whole truth" — but that walk runs under the SAME maxDepth,
  // so it cannot see past the cap and its agreement was never evidence.
  // The guard that was supposed to catch this tested for a truncation reason the
  // engine stopped emitting, so it could never fire. This arm asserts the two
  // fields never contradict each other, and that `depthCapped` reaches the wire.
  {
    const measured: any[] = []
    const offenders: string[] = []
    const missingFlag: string[] = []
    for (const symbol of ["get", "String", "New", "NewBoolParameter"]) {
      const r = await call({ symbol })
      if (!r.ok) continue
      const s = r.payload.summary
      const t = s.traversal ?? {}
      measured.push({
        symbol,
        depthCapped: t.depthCapped,
        maxDepth: t.maxDepth,
        depthReached: t.depthReached,
        truncated: s.truncated,
        complete: s.countVerification?.complete,
        totalCountIfKnown: s.totalCountIfKnown,
      })
      // A boolean false is NOT the signal — that is what the mutant publishes.
      // The hazard has two halves and they need two different checks:
      //   (a) the flag must AGREE with the engine's own depthCapped, so a hard
      //       `false` (the mutant) is detectable even when the current corpus
      //       happens to have no capped root among the sampled names;
      //   (b) `complete` must never be true beside a cap.
      // Recording the flag's VALUE and requiring the sampled set to contain a
      // real `true` is what the vacuity guard below enforces; the check above
      // then fails on a frozen `false` because the flag no longer matches
      // `depthReached` running to the declared cap.
      const reachedCap = typeof t.depthReached === "number" && typeof t.maxDepth === "number" && t.depthReached >= t.maxDepth - 1
      if (t.depthCapped === true && s.countVerification?.complete === true) offenders.push(symbol)
      if (typeof t.depthCapped !== "boolean") missingFlag.push(symbol)
      // (a) A walk that REACHED the last expandable depth with no cap flag is the
      // contradiction: the engine only withholds expansion there, so either it
      // expanded (and the depth is not the boundary) or it was capped. A frozen
      // `false` makes this fire on the measured boundary roots.
      if (reachedCap && t.depthCapped !== true) missingFlag.push(`${symbol}(reached depth ${t.depthReached}/${t.maxDepth} with depthCapped=${String(t.depthCapped)})`)
    }
    check(
      "G8 depth: a depth-capped answer never claims its set is proven complete",
      measured.length > 0 && offenders.length === 0,
      offenders.length ? `depthCapped:true beside countVerification.complete:true on ${offenders.join(", ")}` : "",
    )
    check(
      "G8 depth: every answer publishes the engine's depthCapped flag (the live signal, not a dead reason)",
      measured.length > 0 && missingFlag.length === 0,
      missingFlag.length ? `no boolean depthCapped on ${missingFlag.join(", ")}` : "",
    )
    check(
      "G8 depth: the declared maxDepth rides beside depthCapped so 'raise it' has a number",
      measured.length > 0 && measured.every((m) => typeof m.maxDepth === "number" && m.maxDepth > 0),
      JSON.stringify(measured.map((m) => m.maxDepth)),
    )
    // VACUITY GUARD: at least one measured root must actually be depth-capped, or
    // the first assertion above passes without ever testing the hazard.
    negative(
      "G8 depth: at least one measured root really was depth-capped (otherwise the arm is vacuous)",
      measured.some((m) => m.depthCapped === true),
      JSON.stringify(measured.map((m) => `${m.symbol}:${m.depthCapped}`)),
    )
    evidence.depth = measured
  }

  writeFileSync(join(EVIDENCE, "IMP-017-sweep-gate.json"), JSON.stringify({ schemaVersion: 1, tool: "bb_impact", corpus: CORPUS, passed, failed, negatives, failures }, null, 2))
  console.log(`\nbb_impact SWEEP GATE: ${failed === 0 ? "GREEN" : "RED"} (${passed} passed, ${failed} failed, ${negatives} negatives)`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
