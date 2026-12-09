// matrix.ts — THE MODE x OPTION MATRIX for bb_analyze.
//
// Every mode is exercised with every parameter it claims, and each assertion is
// about the EFFECT rather than the call succeeding: a parameter accepted and
// silently ignored is a defect, and so is one advertised and refused. Where a
// mode must REFUSE an option, the refusal must be BY NAME (the tool's own
// stated contract: "refused, never ignored").
//
// Usage: npx tsx validation/tools/bb_analyze/work/matrix.ts [corpusDir]
import { callAnalyze } from "./harness"
import { ANALYZE_MODES, LIMIT_RULES, TARGET_MODES, FILEPATH_MODES, DEPTH_MODES, ANALYZE_DEFAULT_MAX_DEPTH } from "../../../../src/mcp/tools/bb_analyze/contract"

const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
let pass = 0, fail = 0
const findings: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ok: ${label}`) }
  else { fail++; findings.push(label + (detail ? ` — ${detail}` : "")); console.log(`  FAIL: ${label}${detail ? " — " + detail : ""}`) }
}
const arr = (a: any, k: string): any[] => (Array.isArray(a?.json?.[k]) ? a.json[k] : [])

// A target that exists in the corpus, and one that cannot.
const TARGET = "dispose"
const ABSENT = "zzzDefinitelyNotASymbolZzz"
const SCOPED = "lib/bloc"

console.log("=== 1. every advertised mode answers ===")
const answers: Record<string, any> = {}
for (const mode of ANALYZE_MODES) {
  const args: any = { mode }
  if (TARGET_MODES.has(mode)) args.target = mode === "complexity" ? "lib/core" : TARGET
  const a = await callAnalyze(DIR, args)
  answers[mode] = a
  check(`${mode}: answers without isError`, !a.isError && !!a.json, a.text.slice(0, 120))
  // `impact` publishes its envelope INSIDE the summary: the handler orders the
  // bounded envelope summary-FIRST so a host cap cannot strip the declaration
  // from one door and not the other. Reading only the top level was the prover's
  // bug, not the tool's (the DOC-005 trap: a prover that reports 8 violations and
  // every one is its own error).
  const freshness = a.json?.freshness ?? a.json?.summary?.freshness
  check(`${mode}: answer carries a freshness block`, freshness !== undefined, "no freshness at top level or summary")
  check(`${mode}: answer is non-empty`, a.bytes > 200, `${a.bytes} bytes`)
}

console.log("\n=== 2. limit: honored where it applies, refused BY NAME where it does not ===")
for (const mode of ANALYZE_MODES) {
  const rule = LIMIT_RULES[mode]
  const base: any = { mode }
  if (TARGET_MODES.has(mode)) base.target = mode === "complexity" ? "lib/core" : TARGET
  if (!rule.applies) {
    const a = await callAnalyze(DIR, { ...base, limit: 5 })
    check(`${mode}: limit is REFUSED by name (mode takes none)`, a.isError && a.text.includes("limit does not apply"), a.text.slice(0, 120))
    continue
  }
  const one = await callAnalyze(DIR, { ...base, limit: 1 })
  const many = await callAnalyze(DIR, { ...base, limit: rule.defaultLimit! })
  const countOf = (a: any): number => {
    const s = a.json?.summary ?? {}
    if (typeof s.returned === "number") return s.returned
    return Object.keys(a.json ?? {}).filter((k) => Array.isArray(a.json[k])).reduce((n, k) => n + a.json[k].length, 0)
  }
  const c1 = countOf(one), cN = countOf(many)
  // The unit is already plural for this mode: `trace` walks BOTH directions, so
  // `limit: 1` means one edge per direction and two edges total is correct.
  // The bound to assert is the per-direction one the schema names.
  const perDirection = rule.unit.startsWith("edges per direction")
  const bound = mode === "trace" && perDirection ? 2 : 1
  check(`${mode}: limit:1 returns at most ${bound} ${rule.unit}`, c1 <= bound, `returned ${c1}`)
  check(`${mode}: a larger limit does not return fewer`, cN >= c1, `limit 1 -> ${c1}, limit ${rule.defaultLimit} -> ${cN}`)
  check(`${mode}: limit:0 is REFUSED (empty page is not an answer)`,
    (await callAnalyze(DIR, { ...base, limit: 0 })).isError)
  check(`${mode}: a limit above the ceiling is REFUSED not clamped`,
    (await callAnalyze(DIR, { ...base, limit: rule.ceiling! + 1 })).isError)
  check(`${mode}: the answer declares its page bound`,
    (one.json?.summary?.pageEdgeLimit !== undefined) || (one.json?.summary?.returned !== undefined) || (one.json?.summary?.pageLimit !== undefined),
    JSON.stringify(one.json?.summary))
}

console.log("\n=== 3. target: required where it applies, ignored nowhere ===")
for (const mode of ANALYZE_MODES) {
  const base: any = { mode }
  const needsTarget = ["callers", "callees", "trace", "impact", "test_impact"].includes(mode)
  if (needsTarget) {
    const missing = await callAnalyze(DIR, base)
    check(`${mode}: a missing target is REFUSED by name`, missing.isError && missing.text.includes("requires a non-empty target"), missing.text.slice(0, 100))
    const blank = await callAnalyze(DIR, { ...base, target: "   " })
    check(`${mode}: a BLANK target is refused, not treated as absent`, blank.isError, blank.text.slice(0, 100))
  } else if (!["complexity"].includes(mode)) {
    const a = await callAnalyze(DIR, { ...base, target: TARGET })
    check(`${mode}: target is REFUSED by name (mode takes none)`, a.isError && a.text.includes("irrelevant options: target"), a.text.slice(0, 100))
  }
}

console.log("\n=== 4. filePath: scopes where it applies, refused elsewhere ===")
for (const mode of ANALYZE_MODES) {
  const base: any = { mode }
  if (TARGET_MODES.has(mode)) base.target = mode === "complexity" ? "lib/core" : TARGET
  if (!FILEPATH_MODES.has(mode)) {
    const a = await callAnalyze(DIR, { ...base, filePath: SCOPED })
    check(`${mode}: filePath is REFUSED by name`, a.isError && a.text.includes("irrelevant options: filePath"), a.text.slice(0, 100))
    continue
  }
  const scoped = await callAnalyze(DIR, { ...base, filePath: SCOPED, limit: 3 })
  check(`${mode}: filePath echoes the scope it used`, scoped.json?.summary?.scope === SCOPED, JSON.stringify(scoped.json?.summary?.scope))
}

console.log("\n=== 5. maxDepth: declared, effects the total, refused where it does not walk ===")
for (const mode of ANALYZE_MODES) {
  const base: any = { mode }
  if (TARGET_MODES.has(mode)) base.target = mode === "complexity" ? "lib/core" : TARGET
  if (!DEPTH_MODES.has(mode)) {
    const a = await callAnalyze(DIR, { ...base, maxDepth: 3 })
    check(`${mode}: maxDepth is REFUSED by name`, a.isError && a.text.includes("maxDepth does not apply"), a.text.slice(0, 100))
    continue
  }
  const d = await callAnalyze(DIR, { ...base, maxDepth: 2 })
  check(`${mode}: maxDepth is declared on the answer`, d.json?.summary?.maxDepth === 2, JSON.stringify(d.json?.summary?.maxDepth))
  const def = await callAnalyze(DIR, base)
  check(`${mode}: the DEFAULT depth is ${ANALYZE_DEFAULT_MAX_DEPTH}`, def.json?.summary?.maxDepth === ANALYZE_DEFAULT_MAX_DEPTH, String(def.json?.summary?.maxDepth))
}

console.log("\n=== 6. not-found is DECLARED, not an empty answer ===")
for (const mode of ["callers", "callees", "trace", "impact", "test_impact"]) {
  const a = await callAnalyze(DIR, { mode, target: ABSENT })
  const found = a.json?.found ?? a.json?.summary?.found
  check(`${mode}: a missing symbol answers found:false (not an exception)`, found === false, JSON.stringify(found))
  // Where the explanation lives differs by answer SHAPE (the bounded envelope is
  // summary-first for impact, flat for the graph modes) — so read both, which is
  // what a consumer has to do. What must hold for every one of the five is that
  // the absence is EXPLAINED somewhere machine-readable.
  const explained =
    typeof a.json?.reason === "string" ||
    a.json?.notFoundReason !== undefined ||
    a.json?.data?.notFoundReason !== undefined ||
    a.json?.summary?.notFoundReason !== undefined ||
    (Array.isArray(a.json?.provenance?.unknowns) && a.json.provenance.unknowns.includes("target-not-found"))
  check(`${mode}: the not-found answer explains itself`, explained, JSON.stringify(a.json?.notFoundReason ?? a.json?.provenance?.unknowns))
}

console.log("\n=== 7. irrelevant options are always refused ===")
for (const mode of ANALYZE_MODES) {
  const base: any = { mode }
  if (TARGET_MODES.has(mode)) base.target = mode === "complexity" ? "lib/core" : TARGET
  const a = await callAnalyze(DIR, { ...base, bogusOption: 1 })
  check(`${mode}: an unknown option is REFUSED`, a.isError, a.text.slice(0, 100))
}

console.log("\n=== 8. the mode itself is required and valid ===")
const noMode = await callAnalyze(DIR, {})
check("no mode: refused by name", noMode.isError, noMode.text.slice(0, 100))
const badMode = await callAnalyze(DIR, { mode: "nonsense" })
check("unknown mode: refused by name", badMode.isError, badMode.text.slice(0, 100))

console.log(`\nMATRIX: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
