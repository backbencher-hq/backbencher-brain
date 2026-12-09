// verify-low-rows.ts — ANLZ-004/005/006, each asserted on an OBSERVED effect.
import { callAnalyze } from "./harness"
import { readFileSync } from "node:fs"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
let fail = 0
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "ok" : "FAIL"}: ${label}${ok ? "" : " — " + detail}`)
  if (!ok) fail++
}

// ── ANLZ-006: the key set must not change with the result ──────────────────
const found = await callAnalyze(DIR, { mode: "test_impact", target: "dispose" })
const missing = await callAnalyze(DIR, { mode: "test_impact", target: "zzzNoSuchSymbolZzz" })
// Walk every declared path. A tally map is emitted as its own base path even
// when EMPTY: `unvalidatedByReason: {}` is a declared field that happens to hold
// no entries, and a walker that only reports leaves would make an empty map look
// like a missing key — the exact confusion this assertion exists to prevent.
const TALLY_KEYS = new Set(["unvalidatedByReason", "byCategory", "byLanguage", "byExtension"])
const keys = (o: any, p = "", out: string[] = []) => {
  if (o && typeof o === "object" && !Array.isArray(o)) {
    for (const k of Object.keys(o)) {
      const child = o[k]
      const path = p ? `${p}.${k}` : k
      if (TALLY_KEYS.has(k) && child && typeof child === "object" && !Array.isArray(child)) {
        out.push(path + ".*")
        for (const rk of Object.keys(child)) out.push(`${path}.${rk}`)
      } else keys(child, path, out)
    }
  } else out.push(p)
  return out
}
// The rule is about the SCHEMA of the answer, not about every leaf: a
// `*ByReason` map is a keyed tally whose ENTRIES are data, so it legitimately
// holds different reason names in two answers. What must not change is the set
// of declared FIELDS. Collapsing tally maps to their own path before comparing
// is what makes this assertion test the rule instead of the data.
const TALLY = /\.(unvalidatedByReason|byCategory|byLanguage|byExtension)\.[^.]+$/
const kf = new Set(keys(found.json).map((k) => (TALLY.test(k) ? k.replace(TALLY, ".$1.*") : k)))
const km = new Set(keys(missing.json).map((k) => (TALLY.test(k) ? k.replace(TALLY, ".$1.*") : k)))
const onlyFound = [...kf].filter((x) => !km.has(x))
const onlyMissing = [...km].filter((x) => !kf.has(x))
check("ANLZ-006 test_impact declared-field set is identical found vs not-found",
  onlyFound.length === 0 && onlyMissing.length === 0,
  `only in found: [${onlyFound.join(", ")}] only in not-found: [${onlyMissing.join(", ")}]`)
check("ANLZ-006 not-found summary carries unvalidatedLinks", missing.json?.summary?.unvalidatedLinks === 0, JSON.stringify(missing.json?.summary))
check("ANLZ-006 not-found summary carries unvalidatedByReason as an object", typeof missing.json?.summary?.unvalidatedByReason === "object" && missing.json.summary.unvalidatedByReason !== null, JSON.stringify(missing.json?.summary?.unvalidatedByReason))

// ── ANLZ-005: includeTests is accepted, declared, and CHANGES the answer ───
const off = await callAnalyze(DIR, { mode: "dependencies", limit: 20 })
const on = await callAnalyze(DIR, { mode: "dependencies", limit: 20, includeTests: true })
check("ANLZ-005 includeTests is accepted by validation (no irrelevant-option refusal)", !on.isError, on.text.slice(0, 160))
check("ANLZ-005 summary states which set the rows are from (off)", off.json?.summary?.includeTests === false, JSON.stringify(off.json?.summary?.includeTests))
check("ANLZ-005 summary states which set the rows are from (on)", on.json?.summary?.includeTests === true, JSON.stringify(on.json?.summary?.includeTests))
// The EFFECT must be a changed answer, not merely an accepted argument. A
// directory scope where a test file is a real dependent is the observable case:
// the exclusion is per-row (`testFilesExcluded`) and the restored row raises the
// edge count. Asserting only "the flag is echoed" would pass on a parameter the
// engine ignores, which is the defect ANLZ-005 named.
const SCOPE = "database"
const scopeOff = await callAnalyze(DIR, { mode: "dependencies", filePath: SCOPE, limit: 5 })
const scopeOn = await callAnalyze(DIR, { mode: "dependencies", filePath: SCOPE, limit: 5, includeTests: true })
const edges = (a: any) => (a.json?.dependencies ?? []).reduce((n: number, d: any) => n + d.dependencies.length + d.dependents.length, 0)
const excluded = (a: any) => (a.json?.dependencies ?? []).reduce((n: number, d: any) => n + (d.testFilesExcluded ?? 0), 0)
console.log(`        scoped to ${SCOPE}: off edges=${edges(scopeOff)} excluded=${excluded(scopeOff)}; on edges=${edges(scopeOn)} excluded=${excluded(scopeOn)}`)
check("ANLZ-005 includeTests CHANGES the answer (restores the filtered test edge)",
  edges(scopeOn) > edges(scopeOff) && excluded(scopeOn) < excluded(scopeOff),
  `off edges=${edges(scopeOff)}/excluded=${excluded(scopeOff)} on edges=${edges(scopeOn)}/excluded=${excluded(scopeOn)} — the parameter is echoed but changes nothing`)
const refused = await callAnalyze(DIR, { mode: "stats", includeTests: true })
check("ANLZ-005 includeTests is REFUSED by name on a mode where it does not apply", refused.isError && refused.text.includes("includeTests does not apply"), refused.text.slice(0, 160))
const badType = await callAnalyze(DIR, { mode: "dependencies", includeTests: "yes" })
check("ANLZ-005 includeTests rejects a non-boolean", badType.isError, badType.text.slice(0, 120))

// ── ANLZ-004: the dead import is gone, and the module it named is not needed ─
const src = readFileSync("src/mcp/tools/bb_analyze/handler.ts", "utf8")
check("ANLZ-004 handler no longer imports the unused run-history symbols",
  !src.includes("getAnalysisHistory") && !src.includes("executeAnalysis"))
check("ANLZ-004 handler still imports NOTHING from run-history", !src.includes("analysis/run-history"))

console.log(fail === 0 ? "\nLOW ROWS: PASS" : `\nLOW ROWS: ${fail} FAILURE(S)`)
process.exit(fail === 0 ? 0 : 1)
