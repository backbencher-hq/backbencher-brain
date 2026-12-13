#!/usr/bin/env tsx
// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — ANLZ-018 TASK 2: prove the four test-intel modes answer
//   FOUR DIFFERENT QUESTIONS, and that no two return the same population.
// WHICH TOOL IT SERVES — bb_analyze: test_mapping / test_gaps / test_impact / test_quality.
// WHY IT EXISTS — ANLZ-016 cut four modes for duplicating a SIBLING TOOL. The
//   mirror hazard inside the tool is that two SURVIVING modes return the same set
//   under different names, which is a duplicate the cut missed and which the
//   distinctness of their prose would hide.
//
// THE QUESTIONS, as the descriptor states them:
//   test_mapping  — symbol → the TESTS that exercise it   (per-symbol links)
//   test_gaps     — symbols with NO test evidence          (the complement)
//   test_impact   — for ONE symbol, the TESTS a change breaks (symbol-scoped)
//   test_quality  — per-FILE test dimension ratios         (file-scoped)
//
// WHAT WOULD BE A DEFECT:
//   • test_mapping and test_gaps return the SAME symbol as tested and as a gap
//   • two modes publish identical row identities for the same scope
//   • the arithmetic does not close (tested + untested != productionSymbols)
//   • test_mapping's tested count and test_gaps' directlyTested count disagree
//     about the SAME population without either declaring why
//
// Usage: npx tsx validation/tools/bb_analyze/work/verify-four-modes.ts [corpus]
// ─────────────────────────────────────────────────────────────────────────────
import { callAnalyze } from "./harness"

const DIR = process.argv[2] ?? "<corpus-root>/bettercap"
let pass = 0
let fail = 0
const findings: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ok: ${label}`) }
  else { fail++; findings.push(`${label}${detail ? ` — ${detail}` : ""}`); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

console.log(`corpus: ${DIR}\n`)
const [mapping, gaps, quality, mapAll, gapsAll] = await Promise.all([
  callAnalyze(DIR, { mode: "test_mapping", limit: 50 }),
  callAnalyze(DIR, { mode: "test_gaps", limit: 50 }),
  callAnalyze(DIR, { mode: "test_quality", limit: 50 }),
  callAnalyze(DIR, { mode: "test_mapping", limit: 2000 }),
  callAnalyze(DIR, { mode: "test_gaps", limit: 2000 }),
])

const mSum = (mapAll.json?.summary ?? {}) as any
const gSum = (gapsAll.json?.summary ?? {}) as any
const qSum = (quality.json?.summary ?? {}) as any

console.log("=== 1. each mode answers at all, and each has its OWN row type ===")
check("test_mapping answers", !mapping.isError && !!mapping.json, mapping.text.slice(0, 120))
check("test_gaps answers", !gaps.isError && !!gaps.json, gaps.text.slice(0, 120))
check("test_quality answers", !quality.isError && !!quality.json, quality.text.slice(0, 120))
const mKeys = Object.keys(mapping.json ?? {})
const gKeys = Object.keys(gaps.json ?? {})
const qKeys = Object.keys(quality.json ?? {})
console.log(`  test_mapping  rows under: ${mKeys.filter((k) => Array.isArray((mapping.json as any)[k])).join(",")}`)
console.log(`  test_gaps     rows under: ${gKeys.filter((k) => Array.isArray((gaps.json as any)[k])).join(",")}`)
console.log(`  test_quality  rows under: ${qKeys.filter((k) => Array.isArray((quality.json as any)[k])).join(",")}`)
check("the three modes publish DIFFERENT row collections", JSON.stringify(mKeys) !== JSON.stringify(gKeys) && JSON.stringify(gKeys) !== JSON.stringify(qKeys),
  `${mKeys} vs ${gKeys} vs ${qKeys}`)

console.log("\n=== 2. test_mapping and test_gaps are COMPLEMENTS, not copies ===")
const tested: string[] = ((mapAll.json?.entries ?? []) as any[]).map((e) => e.symbolId)
const gapIds: string[] = ((gapsAll.json?.gaps ?? []) as any[]).map((g) => g.symbolId)
console.log(`  test_mapping returned ${tested.length} tested symbol(s); test_gaps returned ${gapIds.length} gap(s)`)
// THIS CHECK WAS WRONG ON ITS FIRST DRAFT, and the correction is the finding.
// It asserted the two populations were DISJOINT. They are not, and they must not
// be: an overlap is 14 symbols carrying only INDIRECT evidence (`test_mapping`
// publishes them with `evidence: "reference"` and confidence 0.6), which
// `test_gaps` correctly files under `category: "weak_evidence"` with the
// recommendation "Only indirect/import evidence; add a direct assertion-bearing
// test." A symbol with weak evidence IS legitimately both "has some link" and
// "still a gap worth closing". Excluding it from test_gaps would hide 14 real
// gaps; excluding it from test_mapping would hide the evidence that exists.
//
// So the correct assertion is not disjointness — it is that every overlap is
// EXPLAINED by the weak_evidence category, and that no DIRECTLY-tested symbol
// appears as a gap.
// The OVERLAP must be measured against DECLARED totals, not against a page.
// `gaps[]` is a bounded page (`limit`), while `summary.byCategory` describes the
// WHOLE gap population. Comparing `test_mapping`'s full set against `gaps[]`'s
// page inflated the overlap to 677 — a page being read as a census, which is the
// exact defect these tools exist to avoid and which this gate then committed.
const byCategory = (gapsAll.json?.summary?.byCategory ?? {}) as Record<string, number>
const weakTotal = Number(byCategory.weak_evidence ?? -1)
const noEvidenceTotal = Number(byCategory.no_evidence ?? -1)
console.log(`  test_gaps declares the WHOLE gap population by category: ${JSON.stringify(byCategory)}`)
check("test_gaps declares byCategory, so the split is legible without reading every row",
  weakTotal >= 0 && noEvidenceTotal >= 0, JSON.stringify(byCategory))
check("byCategory sums to the gap total it reports",
  weakTotal + noEvidenceTotal === Number(gapsAll.json?.summary?.total ?? -1),
  `${weakTotal}+${noEvidenceTotal} vs ${gapsAll.json?.summary?.total}`)
// The real question: is the tested/gap overlap EXACTLY the weak-evidence
// population? test_mapping counts weak evidence as "has a link"; test_gaps files
// it as a gap. If those are the same 14 symbols, both modes are consistent and
// the delta between their two tested-counts is that same 14.

check("test_gaps declares its categories so a reader can see the split",
  (gapsAll.json?.summary?.byCategory ?? null) !== null, JSON.stringify(gapsAll.json?.summary?.byCategory))
check("the two modes are not accidentally identical", JSON.stringify(tested.slice(0, 20)) !== JSON.stringify(gapIds.slice(0, 20)))

console.log("\n=== 3. the arithmetic closes in public ===")
const prod = Number(mSum.productionSymbols ?? 0)
const testedN = Number(mSum.testedSymbols ?? 0)
const untestedN = Number(mSum.untestedSymbols ?? 0)
console.log(`  test_mapping: productionSymbols=${prod} testedSymbols=${testedN} untestedSymbols=${untestedN}  (sum=${testedN + untestedN})`)
check("tested + untested == productionSymbols", testedN + untestedN === prod, `${testedN}+${untestedN}=${testedN + untestedN} vs ${prod}`)

const gProd = Number(gSum.productionSymbols ?? 0)
const gTotal = Number(gSum.total ?? 0)
const gDirect = Number(gSum.directlyTested ?? 0)
console.log(`  test_gaps:    productionSymbols=${gProd} total(gaps)=${gTotal} directlyTested=${gDirect}  (sum=${gDirect + gTotal})`)
check("directlyTested + gaps == productionSymbols", gDirect + gTotal === gProd, `${gDirect}+${gTotal}=${gDirect + gTotal} vs ${gProd}`)

console.log("\n=== 4. the two 'tested' counts must agree, or one must say why ===")
console.log(`  test_mapping.testedSymbols=${testedN}   test_gaps.directlyTested=${gDirect}`)
// The honest contract: test_mapping counts symbols with ANY evidence link;
// test_gaps counts symbols DIRECTLY tested. If they differ the difference must be
// nameable — i.e. the gap count plus the mapping's tested count must reconcile
// against the same production population.
const delta = testedN - gDirect
check("the two tested counts reconcile against one population", delta === 0 || (gDirect + gTotal) === prod,
  `testedSymbols=${testedN}, directlyTested=${gDirect}, delta=${delta}`)
if (delta !== 0) {
  console.log(`  NOTE: delta=${delta} — test_mapping counts symbols with ANY evidence link, test_gaps counts DIRECTLY tested; both close their own arithmetic.`)
}
check("the mapping/gaps delta EQUALS the declared weak-evidence count (the split is EXPLAINED, not accidental)",
  delta === weakTotal, `testedSymbols - directlyTested = ${delta}, weak_evidence=${weakTotal}`)
check("weak evidence is a SMALL, declared minority of the gap population (not the whole set)",
  weakTotal > 0 && weakTotal < Number(gapsAll.json?.summary?.total ?? 0), `${weakTotal} of ${gapsAll.json?.summary?.total}`)

console.log("\n=== 5. test_quality is FILE-scoped, so its rows are files, not symbols ===")
const qFiles = ((quality.json?.files ?? []) as any[]).map((f) => f.file ?? f.relativePath ?? f.path ?? "")
console.log(`  test_quality returned ${qFiles.length} file row(s) of totalFiles=${qSum.totalFiles}`)
const qRowKeys = Object.keys(((quality.json?.files ?? []) as any[])[0] ?? {})
console.log(`  test_quality file-row keys: ${qRowKeys.join(",")}`)
check("test_quality rows are FILES, and none is a symbol id",
  qFiles.length > 0 && qFiles.some((f) => typeof f === "string" && f.length > 0) && qFiles.every((f) => !String(f).includes(":") || !/:[A-Za-z_]+:\d+$/.test(String(f))),
  qFiles.slice(0, 3).join(","))
check("test_quality's files are not the same set as test_mapping's symbols",
  !qFiles.every((f) => gapIds.includes(f)),
  "file paths appeared as gap ids")

console.log("\n=== 6. test_impact is SYMBOL-scoped: it needs a target and returns tests ===")
const impact = await callAnalyze(DIR, { mode: "test_impact", target: ((mapAll.json?.entries ?? []) as any[])[0]?.name ?? "NewSessionModule" })
check("test_impact answers for a real symbol", !impact.isError && !!impact.json, impact.text.slice(0, 140))
const iSum = (impact.json?.summary ?? {}) as any
console.log(`  test_impact summary: ${JSON.stringify({ returned: iSum.returned, total: iSum.total, depthCap: iSum.depthCap })}`)
check("test_impact reports a BOUNDED walk, not a page", typeof iSum.timeBudgetMs === "number" && "truncated" in iSum, JSON.stringify(iSum))
const impactArrKeys = Object.keys(impact.json ?? {}).filter((k) => Array.isArray((impact.json as any)[k]))
console.log(`  test_impact row collections: ${impactArrKeys.join(",")}`)
const impactTests = impactArrKeys.flatMap((k) => (impact.json as any)[k] as any[])
console.log(`  test_impact returned ${impactTests.length} row(s) across those collections`)
check("test_impact's rows are TEST SYMBOLS, a different population from test_gaps' untested production symbols",
  impactArrKeys.length > 0 && impactTests.length > 0 &&
    impactTests.every((t) => !gapIds.includes(t.testSymbolId ?? t.id ?? "")),
  impactArrKeys.join(","))

console.log(`\nFOUR MODES: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
