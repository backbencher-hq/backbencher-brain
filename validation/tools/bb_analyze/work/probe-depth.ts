// probe-depth.ts — ANLZ-002: is the callers depth hardcoded, and does bb_graph
// answer differently on the SAME index because of it?
import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
for (const depth of [1, 2, 3, 4, 5, 8]) {
  const a = await callAnalyze(DIR, { mode: "callers", target: "dispose", maxDepth: depth })
  if (a.isError) { console.log(`maxDepth=${depth} -> REFUSED ${a.text.slice(0, 120)}`); continue }
  const s = a.json?.summary ?? {}
  console.log(`maxDepth=${depth} -> totalCallers=${s.totalCallers} returned=${s.returnedCallers} maxDepth=${s.maxDepth} maxDepthReached=${s.maxDepthReached} bytes=${a.bytes}`)
}
const base = await callAnalyze(DIR, { mode: "callers", target: "dispose" })
console.log("\ndefault (no maxDepth) summary.maxDepth =", base.json?.summary?.maxDepth,
  "| depthCapped =", base.json?.summary?.depthCapped,
  "| truncationReason =", JSON.stringify(base.json?.summary?.truncationReason))
