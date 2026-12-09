import { analyzeComplexity } from "../../../../src/intelligence/analysis/complexity"
import { getProjectId } from "../../../../src/cli/index"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
try {
  await analyzeComplexity(getProjectId(DIR) as any, { scope: "file", target: "lib" })
  console.log("no throw")
} catch (e: any) {
  console.log("MESSAGE:", e?.message)
  console.log("STACK:\n" + String(e?.stack).split("\n").slice(0, 12).join("\n"))
}
