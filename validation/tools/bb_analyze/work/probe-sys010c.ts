// probe-sys010c.ts — the three remaining divergences, measured exactly.
import { callAnalyze } from "./harness"
import { getProjectId } from "../../../../src/cli/index"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(DIR) as any
const FILE = "_dev/m95_3000_visual_matrix.dart"
const a = await callAnalyze(DIR, { mode: "callers", target: "dispose", file: FILE } as any)
console.log("bb_analyze accepts a `file` disambiguator?", a.isError ? a.text.slice(0,140) : "yes")
const imp = JSON.parse((await (createToolHandlers() as any)["bb_impact"]({ symbol: "dispose" }, { projectId: pid, projectPath: DIR })).content[0].text)
console.log("\nbb_impact answeredAbout:", JSON.stringify(imp?.data?.rootMatch?.answeredAbout))
console.log("bb_impact root (data.root):", JSON.stringify(imp?.data?.root ?? null).slice(0,180))
console.log("bb_impact summary keys:", Object.keys(imp?.summary ?? {}).join(","))
