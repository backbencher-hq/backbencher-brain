import { readFileSync } from "node:fs"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../../../../src/mcp/tool-registry"
import { curation as bb_doc_curation } from "../../../../../script/tool-docs/curation/bb_doc"

const art = JSON.parse(readFileSync("docs/data/public-tools.json", "utf8"))
const entry = art.tools.find((t: any) => t.name === "bb_doc")
const desc = PUBLIC_TOOL_DESCRIPTORS.find((d: any) => d.name === "bb_doc")!
const expected: any = { ...desc, referencePath: "docs/tools/bb_doc.md", ...bb_doc_curation }

const keys = new Set([...Object.keys(entry), ...Object.keys(expected)])
for (const k of keys) {
  const a = JSON.stringify(entry[k]); const b = JSON.stringify(expected[k])
  if (a !== b) console.log(`DIFF key=${k}\n  artifact: ${String(a).slice(0,200)}\n  expected: ${String(b).slice(0,200)}`)
}
console.log("done")
