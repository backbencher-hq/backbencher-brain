// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the independent mode × option sweep for bb_graph. It asks
// the real tool through the CLI door against one named corpus and records, per
// call, exactly which evidence fields, declared bounds and declared-absence
// fields the answer carried.
// WHICH TOOL IT SERVES — bb_graph.
// WHY IT IS SHAPED THIS WAY — an assertion that reads only the field it wants
// cannot tell "the split is honoured" from "the split regressed and the number
// happens to agree", so every row records the full declared-field inventory
// rather than a pass/fail on one comparison. Timing is recorded beside the
// machine's load average, and the startup cost is measured in the same batch and
// subtracted, because this checkout runs under a load that drifts by 10x.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_graph/sweep/*.json.
// EDIT TOGETHER WHEN THIS FILE CHANGES — docs/BB_GRAPH.md, §2.12 of
// docs/TOOLS-LEDGER.md.
// CONTRACTS IT MUST NOT BREAK — read-only: it never writes the index.
// ─────────────────────────────────────────────────────────────────────────────

import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
const OUT = "validation/tools/bb_graph/sweep"
const env = { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: `${ROOT}/.bbdata-readonly` }

function load1(): number {
  return Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0])
}

type Call = {
  id: string
  args: Record<string, unknown>
  exit: number
  ms: number
  load1: number
  ok: boolean
  error?: string
  summary?: Record<string, any>
  declared: Record<string, unknown>
  counts?: Record<string, unknown>
  raw?: string
}

// The fields a bb_graph answer must declare to be auditable. Kept in one place
// so a field that disappears from every answer is visible as a column of nulls
// rather than as a silently shorter report.
const REQUIRED_SUMMARY = [
  "rootMatch",
  "scope",
  "crossCopy",
  "totalCallers",
  "totalCallees",
  "returnedCallers",
  "returnedCallees",
  "returnedEdges",
  "truncated",
  "truncationReasons",
  "depthCapped",
  "maxDepth",
  "maxDepthReached",
  "edgeLimit",
  "maxEdges",
  "timeBudgetMs",
  "filterNarrowed",
  "filterReason",
  "totalsAreLowerBounds",
  "exactCallers",
  "cascadedCallers",
  "deeperCallers",
  "payloadBytes",
]

function callOnce(id: string, args: Record<string, unknown>): Call {
  const t0 = Date.now()
  const l0 = load1()
  let exit = 0
  let out = ""
  try {
    out = execFileSync("node", ["bin/bb", "tool", "bb_graph", "--dir", CORPUS, "--args", JSON.stringify(args)], {
      cwd: ROOT,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch (e: any) {
    exit = e.status ?? 1
    out = String(e.stdout ?? "") + String(e.stderr ?? "")
  }
  const ms = Date.now() - t0
  const rec: Call = { id, args, exit, ms, load1: Math.max(l0, load1()), ok: false, declared: {} }
  let parsed: any = null
  try {
    parsed = JSON.parse(out)
  } catch {
    rec.error = out.slice(0, 600)
    return rec
  }
  if (parsed?.isError === true || parsed?.error) {
    rec.error = String(parsed.error ?? parsed.message ?? out.slice(0, 400))
    rec.summary = parsed.summary
    return rec
  }
  const s = parsed.summary ?? {}
  rec.ok = true
  rec.summary = s
  for (const k of REQUIRED_SUMMARY) {
    rec.declared[k] = k in s ? (s[k] === null ? null : Array.isArray(s[k]) ? `array[${s[k].length}]` : typeof s[k] === "object" ? "object" : s[k]) : "MISSING"
  }
  rec.counts = {
    totalCallers: s.totalCallers,
    returnedCallers: s.returnedCallers,
    rowsCallers: parsed?.data?.callers?.length ?? null,
    totalCallees: s.totalCallees,
    returnedCallees: s.returnedCallees,
    rowsCallees: parsed?.data?.callees?.length ?? null,
    returnedEdges: s.returnedEdges,
    invariant:
      typeof s.exactCallers === "number" && typeof s.cascadedCallers === "number" && typeof s.deeperCallers === "number"
        ? s.exactCallers + s.cascadedCallers + s.deeperCallers === s.totalCallers
        : null,
    depthCapped: s.depthCapped,
    maxDepth: s.maxDepth,
    maxDepthReached: s.maxDepthReached,
    rootMatchVia: s?.rootMatch?.via ?? null,
    nameMatches: s?.rootMatch?.nameMatches ?? null,
    disambiguatedBy: s?.rootMatch?.disambiguatedBy ?? null,
    pickedFile: s?.rootMatch?.picked?.file ?? null,
    aggregation: s?.scope?.aggregation ?? null,
    ambiguousCrossCopies: s?.scope?.ambiguousCrossCopies ?? null,
    crossCopyNameMatches: s?.crossCopy?.nameMatches ?? null,
    copiesMeasured: s?.crossCopy?.copiesMeasured ?? null,
    callersAcrossCopies: s?.crossCopy?.callersAcrossCopies ?? null,
    pickedCallers: s?.crossCopy?.pickedCallers ?? null,
    pickedRank: s?.crossCopy?.pickedRank ?? null,
    callerBudgetExhausted: s.callerBudgetExhausted,
    calleeBudgetExhausted: s.calleeBudgetExhausted,
    cappedQueries: s.cappedQueries,
    callersIfUncapped: s.callersIfUncapped ?? null,
    calleesIfUncapped: s.calleesIfUncapped ?? null,
    timeBudgetExhausted: s.timeBudgetExhausted,
    totalEdgeLimitReached: s.totalEdgeLimitReached,
    filterReason: s.filterReason,
    relationshipTypesUsed: s?.scope?.relationshipTypes ?? null,
    crossLanguageExcluded: s.crossLanguageExcluded,
    unknownCount: Array.isArray(parsed?.data?.provenance?.unknowns) ? parsed.data.provenance.unknowns.length : null,
    provenanceTruncated: parsed?.data?.provenance?.truncated,
    edgeFields: parsed?.data?.callers?.[0] ? Object.keys(parsed.data.callers[0]).sort().join(",") : null,
  }
  return rec
}

function main(): void {
  const rows: Call[] = []
  const HUB = "Run" // 425 declared callers on this corpus: large enough to hit bounds
  const DUP = "NewSessionModule" // several stored copies in bettercap

  // ── startup control, measured in the same batch ─────────────────────────
  const startup: number[] = []
  const loads: number[] = []
  for (let i = 0; i < 5; i++) {
    const t = Date.now()
    execFileSync("node", ["bin/bb", "version"], { cwd: ROOT, env, encoding: "utf8" })
    startup.push(Date.now() - t)
    loads.push(load1())
  }
  const startupMedian = [...startup].sort((a, b) => a - b)[2]

  // ── direction ───────────────────────────────────────────────────────────
  for (const d of ["callers", "callees", "both"] as const) rows.push(callOnce(`direction:${d}`, { symbol: HUB, direction: d }))

  // ── depth: the number must not change MEANING with maxDepth ─────────────
  for (const md of [1, 2, 3, 5, 10]) rows.push(callOnce(`depth:${md}`, { symbol: HUB, maxDepth: md }))

  // ── relationshipTypes: canonical, alias, unknown, empty ─────────────────
  rows.push(callOnce("types:calls", { symbol: HUB, relationshipTypes: ["calls"] }))
  rows.push(callOnce("types:alias-call", { symbol: HUB, relationshipTypes: ["call"] }))
  rows.push(callOnce("types:unknown-knex", { symbol: HUB, relationshipTypes: ["knex"] }))
  rows.push(callOnce("types:empty", { symbol: HUB, relationshipTypes: [] }))
  rows.push(callOnce("types:dup-and-alias", { symbol: HUB, relationshipTypes: ["calls", "call"] }))

  // ── includeCrossLanguage ────────────────────────────────────────────────
  rows.push(callOnce("xl:true", { symbol: HUB, includeCrossLanguage: true }))
  rows.push(callOnce("xl:false", { symbol: HUB, includeCrossLanguage: false }))

  // ── edgeLimit: the declared-uncapped path ───────────────────────────────
  for (const el of [5, 50, 5000]) rows.push(callOnce(`edgeLimit:${el}`, { symbol: HUB, edgeLimit: el }))
  rows.push(callOnce("edgeLimit:fractional", { symbol: HUB, edgeLimit: 5.5 }))

  // ── maxEdges: the whole-answer cap ──────────────────────────────────────
  for (const me of [1, 100, 5000]) rows.push(callOnce(`maxEdges:${me}`, { symbol: HUB, maxEdges: me }))
  rows.push(callOnce("maxEdges:fractional", { symbol: HUB, maxEdges: 10.5 }))

  // ── timeBudgetMs ────────────────────────────────────────────────────────
  for (const tb of [0, 1, 50]) rows.push(callOnce(`timeBudget:${tb}`, { symbol: HUB, timeBudgetMs: tb }))

  // ── file disambiguation + same-named copies ─────────────────────────────
  rows.push(callOnce("file:session.go", { symbol: HUB, file: "session/session.go" }))
  rows.push(callOnce("file:absolute", { symbol: HUB, file: `${CORPUS}/session/session.go` }))
  rows.push(callOnce("file:nonexistent", { symbol: HUB, file: "no/such/file.go" }))
  rows.push(callOnce("dup:bare", { symbol: DUP }))
  rows.push(callOnce("dup:qualified", { symbol: "Run.decoder" }))

  // ── declared absence / refusals ─────────────────────────────────────────
  rows.push(callOnce("absent:no-such-symbol", { symbol: "zzz_no_such_symbol_zzz" }))
  rows.push(callOnce("absent:blank", { symbol: "" }))
  rows.push(callOnce("absent:missing-arg", {}))
  rows.push(callOnce("absent:unknown-option", { symbol: HUB, scope: "project" }))

  const result = {
    schemaVersion: 1,
    tool: "bb_graph",
    corpus: CORPUS,
    corpusPopulation: { files: 1981, symbols: 55829, relationships: 112221 },
    projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857",
    command:
      "BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly node bin/bb tool bb_graph --dir <corpus-root>/bettercap --args '<json>'",
    startupMs: { runs: startup, median: startupMedian, loads },
    generatedAt: new Date().toISOString(),
    rows,
  }
  writeFileSync(`${OUT}/matrix.json`, JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
}

main()
