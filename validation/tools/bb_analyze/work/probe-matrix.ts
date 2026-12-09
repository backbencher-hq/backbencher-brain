// probe-matrix.ts — first pass: what does each mode/option actually DO?
import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const cases: Array<[string, Record<string, unknown>]> = [
  ["callers default", { mode: "callers", target: "dispose" }],
  ["callees default", { mode: "callees", target: "dispose" }],
  ["trace default", { mode: "trace", target: "dispose" }],
  ["dependencies default", { mode: "dependencies" }],
  ["stats", { mode: "stats" }],
  ["complexity project", { mode: "complexity" }],
  ["complexity scoped", { mode: "complexity", target: "lib" }],
  ["impact", { mode: "impact", target: "dispose" }],
  ["test_mapping", { mode: "test_mapping" }],
  ["test_gaps", { mode: "test_gaps" }],
  ["test_impact", { mode: "test_impact", target: "dispose" }],
  ["test_quality", { mode: "test_quality" }],
  ["test_quality scoped", { mode: "test_quality", filePath: "lib" }],
]
for (const [label, args] of cases) {
  const a = await callAnalyze(DIR, args)
  const keys = a.json ? Object.keys(a.json).join(",") : "-"
  console.log(`\n### ${label}  isError=${a.isError} bytes=${a.bytes} ms=${Math.round(a.ms)}`)
  console.log("  keys:", keys)
  if (a.json?.summary) console.log("  summary:", JSON.stringify(a.json.summary).slice(0, 400))
  if (!a.json) console.log("  TEXT:", a.text.slice(0, 300))
}
