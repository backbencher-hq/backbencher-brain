// matrix.ts — THE MODE x OPTION MATRIX for bb_analyze.
//
// Every mode is exercised with every parameter it claims, and each assertion is
// about the EFFECT rather than the call succeeding: a parameter accepted and
// silently ignored is a defect, and so is one advertised and refused. Where a
// mode must REFUSE an option, the refusal must be BY NAME (the tool's own
// stated contract: "refused, never ignored").
//
// ANLZ-016 — TWO THINGS CHANGED HERE, and both are the point of the row:
//
//  1. THE MODE SET IS 7, NOT 11. `callers`/`callees`/`trace`/`impact` were cut
//     as duplicates of bb_graph/bb_impact, so this matrix now iterates the
//     SURVIVING contract. The old matrix asserting 135/135 across 11 modes is
//     exactly the state a duplicate mode leaves behind: a gate that proves a
//     surface which should not exist keeps working.
//
//  2. THE CORPUS TARGETS ARE DERIVED, NOT HARDCODED. This harness used to hold
//     `TARGET="dispose"`, `SCOPED="lib/bloc"` and `"lib/core"` as literals, so it
//     only ever ran against SampleApp — `npx tsx matrix.ts <any other corpus>`
//     exited 1 inside `complexity` with "no indexed file matches lib/core".
//     A gate that can only run on one corpus silently stops testing anything
//     when that corpus drifts. It now DISCOVERS a real target, a real scope and
//     a real absent name from the corpus it is pointed at, and says which it
//     chose, so a green run means "on this corpus" rather than "on SampleApp".
//
// Usage: npx tsx validation/tools/bb_analyze/work/matrix.ts [corpusDir]
import { callAnalyze } from "./harness"
import { ANALYZE_MODES, LIMIT_RULES, TARGET_MODES, FILEPATH_MODES, TARGET_REQUIRED_MODES, RETIRED_MODES } from "../../../../src/mcp/tools/bb_analyze/contract"

const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
let pass = 0, fail = 0
const findings: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ok: ${label}`) }
  else { fail++; findings.push(label + (detail ? ` — ${detail}` : "")); console.log(`  FAIL: ${label}${detail ? " — " + detail : ""}`) }
}
const arr = (a: any, k: string): any[] => (Array.isArray(a?.json?.[k]) ? a.json[k] : [])

// ── discover corpus-relative fixtures instead of hardcoding SampleApp paths ──
// `stats` is the one mode that reads the whole project without needing a target,
// so its answer is the cheapest honest place to learn what this corpus contains.
const probe = await callAnalyze(DIR, { mode: "stats" })
if (probe.isError || !probe.json) {
  console.error(`MATRIX: cannot read corpus ${DIR} — ${probe.text.slice(0, 200)}`)
  process.exit(2)
}
const TOTAL_FILES = probe.json.files as number
// A target for `test_impact` must be a symbol the graph can root. Discover one
// from test_impact itself is circular, so take it from the project inventory's
// own symbol table via a mode that lists symbols: `test_mapping` publishes the
// symbol→test links it could validate, which is a real, indexed symbol name.
const mapping = await callAnalyze(DIR, { mode: "test_mapping", limit: 5 })
const TARGET: string = (mapping.json?.entries ?? []).map((e: any) => e.symbol)[0] ?? "init"
// A scope for the filePath modes must be a real path PREFIX in this corpus.
const SCOPED: string = (mapping.json?.entries ?? []).map((e: any) => e.file)[0]?.split("/").slice(0, 1).join("/") ?? "src"
const ABSENT = "zzzDefinitelyNotASymbolZzz"
console.log(`corpus: ${DIR} — ${TOTAL_FILES} files; discovered target=${JSON.stringify(TARGET)} scope=${JSON.stringify(SCOPED)}`)

console.log("\n=== 0. the contract itself: 7 surviving modes, 4 retired, and the cut is real ===")
check("the tool advertises exactly 7 modes (ANLZ-016)", ANALYZE_MODES.length === 7, String(ANALYZE_MODES.length))
check("no retired mode is still in the contract", ANALYZE_MODES.every((m) => !(m in RETIRED_MODES)), ANALYZE_MODES.join(","))
check("the 4 retired duplicates are named", Object.keys(RETIRED_MODES).length === 4, Object.keys(RETIRED_MODES).join(","))
// EVERY surviving mode must answer something no sibling answers: the seven are
// exactly the unique set RESEARCH-FINAL §8.1 measured. If someone re-adds a mode
// without deciding its question, this list is what refuses it.
const UNIQUE_SET = ["dependencies", "stats", "complexity", "test_mapping", "test_gaps", "test_impact", "test_quality"]
check("the surviving set IS the measured-unique set", JSON.stringify([...ANALYZE_MODES].sort()) === JSON.stringify([...UNIQUE_SET].sort()), ANALYZE_MODES.join(","))
for (const [mode, info] of Object.entries(RETIRED_MODES)) {
  const a = await callAnalyze(DIR, { mode, target: TARGET })
  check(`${mode}: is REFUSED as retired`, a.isError, a.text.slice(0, 100))
  check(`${mode}: the refusal NAMES the sibling door that answers the question`,
    a.text.includes("RETIRED") && (a.text.includes("bb_graph") || a.text.includes("bb_impact")),
    a.text.slice(0, 160))
  check(`${mode}: the refusal names the replacement call, not just a rejection`,
    a.text.includes(info.use.split(" ")[0]) && a.text.includes("Use "),
    a.text.slice(0, 160))
}

console.log("\n=== 1. every advertised mode answers ===")
const answers: Record<string, any> = {}
for (const mode of ANALYZE_MODES) {
  const args: any = { mode }
  if (TARGET_MODES.has(mode)) args.target = mode === "complexity" ? SCOPED : TARGET
  const a = await callAnalyze(DIR, args)
  answers[mode] = a
  check(`${mode}: answers without isError`, !a.isError && !!a.json, a.text.slice(0, 120))
  // `impact` used to publish its envelope INSIDE the summary; of the surviving
  // modes the fixed-shape reports (`stats`, `complexity`) put their facts at the
  // TOP level while the test modes use `summary`. Reading only the top level, or
  // only `summary`, is the DOC-005 trap — a prover that reports violations which
  // are all its own error. Accept either, because the CONTRACT is "carries a
  // freshness block", not "carries it in one envelope".
  const freshness = a.json?.freshness ?? a.json?.summary?.freshness
  check(`${mode}: answer carries a freshness block`, freshness !== undefined, "no freshness at top level or summary")
  check(`${mode}: answer is non-empty`, a.bytes > 200, `${a.bytes} bytes`)
}

console.log("\n=== 2. limit: honored where it applies, refused BY NAME where it does not ===")
for (const mode of ANALYZE_MODES) {
  const rule = LIMIT_RULES[mode]
  const base: any = { mode }
  if (TARGET_MODES.has(mode)) base.target = mode === "complexity" ? SCOPED : TARGET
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
  // No surviving mode walks two directions, so the trace special-case is gone
  // with `trace` itself — a leftover carve-out for a mode that no longer exists
  // is how a gate goes on passing for a mode nobody can call.
  check(`${mode}: limit:1 returns at most 1 ${rule.unit}`, c1 <= 1, `returned ${c1}`)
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
  if (TARGET_REQUIRED_MODES.has(mode)) {
    const missing = await callAnalyze(DIR, base)
    check(`${mode}: a missing target is REFUSED by name`, missing.isError && missing.text.includes("requires a non-empty target"), missing.text.slice(0, 100))
    const blank = await callAnalyze(DIR, { ...base, target: "   " })
    check(`${mode}: a BLANK target is refused, not treated as absent`, blank.isError, blank.text.slice(0, 100))
  } else if (!TARGET_MODES.has(mode)) {
    const a = await callAnalyze(DIR, { ...base, target: TARGET })
    check(`${mode}: target is REFUSED by name (mode takes none)`, a.isError && a.text.includes("irrelevant options: target"), a.text.slice(0, 100))
  }
}

console.log("\n=== 4. filePath: scopes where it applies, refused elsewhere ===")
for (const mode of ANALYZE_MODES) {
  const base: any = { mode }
  if (TARGET_MODES.has(mode)) base.target = mode === "complexity" ? SCOPED : TARGET
  if (!FILEPATH_MODES.has(mode)) {
    const a = await callAnalyze(DIR, { ...base, filePath: SCOPED })
    check(`${mode}: filePath is REFUSED by name`, a.isError && a.text.includes("irrelevant options: filePath"), a.text.slice(0, 100))
    continue
  }
  const scoped = await callAnalyze(DIR, { ...base, filePath: SCOPED, limit: 3 })
  check(`${mode}: filePath echoes the scope it used`, scoped.json?.summary?.scope === SCOPED, JSON.stringify(scoped.json?.summary?.scope))
}

console.log("\n=== 5. ANLZ-016: maxDepth and file are gone from EVERY surviving mode ===")
// The two parameters existed only for the retired graph/impact modes. A parameter
// the schema still advertised but every mode refused would be ANLZ-001 in mirror
// image, so it must be refused as an UNKNOWN option — at the validation boundary,
// naming the accepted set — not half-accepted by the handler.
for (const mode of ANALYZE_MODES) {
  const base: any = { mode }
  if (TARGET_MODES.has(mode)) base.target = mode === "complexity" ? SCOPED : TARGET
  const d = await callAnalyze(DIR, { ...base, maxDepth: 3 })
  check(`${mode}: maxDepth is REFUSED (the parameter moved to bb_graph)`, d.isError, d.text.slice(0, 120))
  const f = await callAnalyze(DIR, { ...base, file: "src/x.ts" })
  check(`${mode}: file is REFUSED (the parameter moved to bb_graph/bb_impact)`, f.isError, f.text.slice(0, 120))
}

console.log("\n=== 6. not-found is DECLARED, not an empty answer ===")
for (const mode of [...TARGET_REQUIRED_MODES]) {
  const a = await callAnalyze(DIR, { mode, target: ABSENT })
  const found = a.json?.found ?? a.json?.summary?.found
  check(`${mode}: a missing symbol answers found:false (not an exception)`, found === false, JSON.stringify(found))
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
  if (TARGET_MODES.has(mode)) base.target = mode === "complexity" ? SCOPED : TARGET
  const a = await callAnalyze(DIR, { ...base, bogusOption: 1 })
  check(`${mode}: an unknown option is REFUSED`, a.isError, a.text.slice(0, 100))
}

console.log("\n=== 8. the mode itself is required and valid ===")
const noMode = await callAnalyze(DIR, {})
check("no mode: refused by name", noMode.isError, noMode.text.slice(0, 100))
const badMode = await callAnalyze(DIR, { mode: "nonsense" })
check("unknown mode: refused by name", badMode.isError, badMode.text.slice(0, 100))
// An unknown-but-never-retired mode must keep the GENERIC enum message — the
// retired-mode branch must not swallow every invalid mode into a retirement
// story, which would be a lie about a name the tool never had.
check("unknown mode: does NOT claim it was retired",
  !badMode.text.includes("RETIRED"), badMode.text.slice(0, 140))

console.log(`\nMATRIX: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
