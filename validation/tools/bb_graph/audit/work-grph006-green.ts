// Author: Muhammad Ishaq Khan
// GRPH-006 GREEN prover: does an edge whose stored evidence_class is EMPTY reach a
// bb_graph answer carrying a DERIVED tier (never a null / never an absent field)?
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { TOOL_DESCRIPTORS } from "../../../../src/mcp/tool-registry"

const SRC =
  "export class Box {\n" +
  "  alpha(): number { return this.beta() }\n" +
  "  beta(): number { return 1 }\n" +
  "}\n"

async function main(): Promise<number> {
  const dir = mkdtempSync(path.join(tmpdir(), "grph006-"))
  mkdirSync(path.join(dir, "src"), { recursive: true })
  writeFileSync(path.join(dir, "src", "box.ts"), SRC)
  const projectId = getProjectId(dir)
  await indexProjectParallel(projectId, dir, {})
  const raw = await BrainDatabase.getRawInstance(projectId)

  // FORCE the shape the row is about: every row's class emptied. `evidence_class`
  // is a VIRTUAL GENERATED column (`json_extract(metadata,'$.evidenceClass')`), so
  // it cannot be written — the writable source of truth is the metadata key.
  raw.prepare("UPDATE brain_relationship SET metadata = json_remove(metadata, '$.evidenceClass') WHERE project_id = ?").run(projectId)
  const emptyNow = (raw.prepare(
    "SELECT COUNT(*) n FROM brain_relationship WHERE project_id=? AND (evidence_class IS NULL OR evidence_class='')",
  ).get(projectId) as any).n
  const kinds = raw.prepare("SELECT relationship_type t, COUNT(*) n FROM brain_relationship WHERE project_id=? GROUP BY 1").all(projectId) as any[]
  console.log("empty-class rows in fixture:", emptyNow, "| kinds:", JSON.stringify(kinds))

  const handlers = createToolHandlers()
  const descriptor: any = (TOOL_DESCRIPTORS as any[]).find((d) => d.name === "bb_graph")
  const res: any = await handlers["bb_graph"]!({ symbol: "Box", direction: "both" } as any, { projectId, projectPath: dir })
  const text = String(res?.content?.[0]?.text ?? "")
  if (res?.isError) { console.log("DOOR ERROR:", text.slice(0, 300)); return 1 }
  const json = JSON.parse(text)
  const data = json.data ?? json
  const edges: any[] = [...(data.callers ?? []), ...(data.callees ?? []), ...(data.edges ?? [])]
  console.log("edges answered:", edges.length)
  let nullTier = 0
  for (const e of edges) {
    const t = e.tier
    if (!t) nullTier++
  }
  console.log("edges with NO tier:", nullTier)
  console.log("sample tiers:", JSON.stringify(edges.slice(0, 6).map((e) => ({ kind: e.relationshipType, tier: e.tier, claim: e.storedTierClaim }))))
  const ok = edges.length > 0 && nullTier === 0 && edges.every((e) => typeof e.tier === "string" && e.tier.length > 0)
  console.log(ok ? "\nGRPH-006: GREEN — empty stored class still yields a DERIVED tier on every edge" : "\nGRPH-006: RED — an edge answered without a tier")
  return ok ? 0 : 1
}
main().then((c) => process.exit(c)).catch((e) => { console.error(e); process.exit(1) })
