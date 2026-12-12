import { readFileSync } from "node:fs"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../../../../src/mcp/tool-registry"

const art = JSON.parse(readFileSync("docs/data/public-tools.json", "utf8"))
console.log("tools:", art.tools.length, "descriptors:", PUBLIC_TOOL_DESCRIPTORS.length)
for (const desc of PUBLIC_TOOL_DESCRIPTORS) {
  const entry: any = art.tools.find((t: any) => t.name === desc.name)
  if (!entry) { console.log(`${desc.name}: MISSING FROM ARTIFACT`); continue }
  const diffs: string[] = []
  for (const k of ["description", "modes", "mutability", "requiresIndex", "inputSchema", "documentation"]) {
    if (JSON.stringify(entry[k]) !== JSON.stringify((desc as any)[k])) diffs.push(k)
  }
  if (diffs.length) console.log(`${desc.name}: descriptor differs on ${diffs.join(",")}`)
}
