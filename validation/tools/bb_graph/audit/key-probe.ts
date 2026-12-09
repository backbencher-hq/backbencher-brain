import { TOOL_DESCRIPTORS } from "../../../../src/mcp/tool-registry"
import { validateToolArguments } from "../../../../src/mcp/tool-validation"
const d: any = (TOOL_DESCRIPTORS as any[]).find((x) => x.name === "bb_graph")
for (const args of [{ symbol: "x", includeTests: false }, { symbol: "x", layout: "force" }, { symbol: "x", excludePatterns: ["a"] }]) {
  try { validateToolArguments(d, args); console.log("ACCEPTED", JSON.stringify(args)) }
  catch (e: any) { console.log("REFUSED ", JSON.stringify(args), "->", String(e.message).slice(0, 90)) }
}
process.exit(0)
