// Surgical patch of docs/data/public-tools.json for bb_health ONLY.
//
// The `--only <tool> --write` path writes the page and never the artifact, so a
// curation edit leaves the JSON stale. The alternative is a FULL regeneration,
// which is exactly what SYS-015 records destroying other lanes' pages. This
// patches the two curated fields that changed, byte-for-byte from the same
// curation module the generator reads, and nothing else.
import { readFileSync, writeFileSync } from "node:fs"
import { curation } from "../../../../script/tool-docs/curation/bb_health"

const P = "docs/data/public-tools.json"
const raw = readFileSync(P, "utf8")
const doc = JSON.parse(raw)
const tool = doc.tools.find((t: any) => t.name === "bb_health")
if (!tool) throw new Error("bb_health missing from the artifact")

const before = { returns: tool.returns, safety: tool.safety }
tool.returns = [...curation.returns]
tool.safety = curation.safety
const after = { returns: tool.returns, safety: tool.safety }

// Serialisation must match the generator exactly (2-space JSON + newline).
writeFileSync(P, `${JSON.stringify(doc, null, 2)}\n`)
const changed = [
  ...(JSON.stringify(before.returns) !== JSON.stringify(after.returns) ? ["returns"] : []),
  ...(before.safety !== after.safety ? ["safety"] : []),
]
console.log(`patched fields: ${JSON.stringify(changed)}`)
