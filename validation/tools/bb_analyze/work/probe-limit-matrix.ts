// probe-limit-matrix.ts — for EVERY mode: is `limit` honored, ignored, or refused?
// A parameter accepted and silently ignored is a defect; a parameter advertised
// and refused is a defect. This prints the observed truth per mode.
import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const cases: Array<[string, Record<string, unknown>]> = [
  ["callers", { mode: "callers", target: "dispose" }],
  ["callees", { mode: "callees", target: "dispose" }],
  ["trace", { mode: "trace", target: "dispose" }],
  ["dependencies", { mode: "dependencies" }],
  ["stats", { mode: "stats" }],
  ["complexity", { mode: "complexity" }],
  ["impact", { mode: "impact", target: "dispose" }],
  ["test_mapping", { mode: "test_mapping" }],
  ["test_gaps", { mode: "test_gaps" }],
  ["test_impact", { mode: "test_impact", target: "dispose" }],
  ["test_quality", { mode: "test_quality" }],
]
for (const [label, base] of cases) {
  const out: string[] = []
  for (const limit of [1, 3]) {
    const a = await callAnalyze(DIR, { ...base, limit })
    let effect = "?"
    if (a.isError) effect = "REFUSED: " + a.text.slice(0, 90)
    else if (!a.json) effect = "nonjson"
    else {
      const s = a.json.summary ?? {}
      const carriers = Object.keys(a.json).filter(k => Array.isArray(a.json[k])).map(k => `${k}=${a.json[k].length}`)
      effect = `bytes=${a.bytes} ${carriers.join(" ")||"(no arrays)"} s.returned=${s.returned ?? s.returnedCallers ?? "-"} s.pageEdgeLimit=${s.pageEdgeLimit ?? "-"}`
    }
    out.push(`  limit=${limit}: ${effect}`)
  }
  const b = await callAnalyze(DIR, { ...base, limit: 999999 })
  const big = b.isError ? "REFUSED: " + b.text.slice(0, 80) : `ACCEPTED bytes=${b.bytes}`
  console.log(`### ${label}\n${out.join("\n")}\n  limit=999999: ${big}`)
}
