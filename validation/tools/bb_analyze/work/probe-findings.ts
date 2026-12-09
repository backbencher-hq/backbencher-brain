import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
// F1: impact has no freshness block on the OUTER object?
const imp = await callAnalyze(DIR, { mode: "impact", target: "dispose" })
console.log("impact top keys:", Object.keys(imp.json ?? {}).join(","))
console.log("impact summary.freshness:", JSON.stringify(imp.json?.summary?.freshness))
console.log("impact data.freshness:", JSON.stringify(imp.json?.data?.freshness))
// F2: trace with limit 1
const tr = await callAnalyze(DIR, { mode: "trace", target: "dispose", limit: 1 })
console.log("\ntrace limit=1: callers", tr.json?.callers?.length, "callees", tr.json?.callees?.length,
  "summary.pageEdgeLimit", tr.json?.summary?.pageEdgeLimit, "returnedCallers", tr.json?.summary?.returnedCallers, "returnedCallees", tr.json?.summary?.returnedCallees)
// F3: impact not-found
const nf = await callAnalyze(DIR, { mode: "impact", target: "zzzNoSuchZzz" })
console.log("\nimpact not-found: isError", nf.isError, "found", nf.json?.summary?.found, "notFoundReason", JSON.stringify(nf.json?.summary?.notFoundReason), "keys", Object.keys(nf.json?.summary ?? {}).join(","))
console.log("  top keys:", Object.keys(nf.json ?? {}).join(","))
console.log("  data keys:", Object.keys(nf.json?.data ?? {}).join(","))
const ti = await callAnalyze(DIR, { mode: "test_impact", target: "zzzNoSuchZzz" })
console.log("\ntest_impact not-found: keys", Object.keys(ti.json ?? {}).join(","))
console.log("  reason?", JSON.stringify(ti.json?.reason), "notFoundReason?", JSON.stringify(ti.json?.notFoundReason))
