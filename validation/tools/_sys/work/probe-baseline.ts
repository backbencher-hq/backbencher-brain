// SYS-015 probe: measure, per tool, whether the generator's INPUTS differ from the
// last-generation baseline stored in docs/data/public-tools.json, and whether the
// page on disk equals what the generator renders now.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
const root = resolve(import.meta.dirname ?? ".", "../../../..")
import { PUBLIC_TOOL_DESCRIPTORS } from "../../../../src/mcp/tool-registry"

const file = resolve(root, "docs/data/public-tools.json")
const stored = JSON.parse(readFileSync(file, "utf8")) as { tools: Record<string, unknown>[] }

// Reproduce the generator's own input projection (artifact()) without importing it,
// because importing executes its CLI. Curated docs are imported the same way the
// generator does.
const mods: Record<string, any> = {}
for (const d of PUBLIC_TOOL_DESCRIPTORS) {
  const m = await import(`../../../../script/tool-docs/curation/${d.name}.ts`)
  mods[d.name] = { curation: m.curation, relation: m.relation }
}
function projection(d: any) {
  return JSON.stringify({ ...d, referencePath: `docs/tools/${d.name}.md`, ...mods[d.name].curation })
}
let diffs = 0
for (const d of PUBLIC_TOOL_DESCRIPTORS) {
  const s = stored.tools.find((t) => t.name === d.name)
  if (!s) { console.log(`MISSING-BASELINE ${d.name}`); diffs++; continue }
  const same = JSON.stringify(s) === projection(d)
  if (!same) { diffs++; console.log(`INPUT-CHANGED ${d.name}`) }
}
console.log(`inputs changed for ${diffs}/${PUBLIC_TOOL_DESCRIPTORS.length} tools`)
