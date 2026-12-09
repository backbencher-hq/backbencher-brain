import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/cli/index"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(DIR) as any
const res = await (createToolHandlers() as any)["bb_impact"]({ symbol: "dispose" }, { projectId: pid, projectPath: DIR })
const d = JSON.parse(res.content[0].text)
console.log("top keys:", Object.keys(d).join(","))
const walk = (o: any, p = "", out: string[] = []) => {
  if (o && typeof o === "object" && !Array.isArray(o)) for (const k of Object.keys(o)) walk(o[k], p ? `${p}.${k}` : k, out)
  else out.push(p)
  return out
}
console.log("\npaths containing rootMatch/nameMatches/crossCopy/answeredAbout:")
for (const k of walk(d)) if (/rootMatch|nameMatches|crossCopy|answeredAbout/.test(k)) console.log("  " + k)
