// probe-ambiguity.ts — SYS-010: what does each tool say about the SAME ambiguous name?
import { callAnalyze } from "./harness"
import { getProjectId } from "../../../../src/cli/index"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const NAME = process.argv[3] ?? "dispose"
const a = await callAnalyze(DIR, { mode: "callers", target: NAME })
console.log("=== bb_analyze callers", NAME)
console.log("  rootMatch (raw):", JSON.stringify(a.json?.rootMatch))
console.log("  rootResolution:", JSON.stringify(a.json?.rootResolution))
console.log("  rootCandidates:", a.json?.rootCandidates)
console.log("  summary.totalCallers:", a.json?.summary?.totalCallers)
console.log("  summary.crossCopy:", JSON.stringify(a.json?.summary?.crossCopy))
console.log("  root:", JSON.stringify(a.json?.root ?? null).slice(0, 200))
console.log("  provenance.unknowns:", JSON.stringify(a.json?.provenance?.unknowns ?? []).slice(0, 400))
