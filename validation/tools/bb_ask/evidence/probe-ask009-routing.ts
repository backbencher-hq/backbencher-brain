// PROBE (ASK-009 / ASK-001 premise): does the 5% floor actually gate the scan?
// The floor's verdict is `planEmbeddingSpaces().compareModel`. If nothing in the
// search path READS it, the floor is a dead enforcement point and the vector route
// runs regardless. Measured against the read-only SampleApp index.
import { planEmbeddingSpaces, readEmbeddingSpaces } from "../../../../src/brain/semantic/embedding-spaces"
import { BrainDatabase } from "../../../../src/brain/database"

process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.env.BB_PROBE_PROJECT!

const raw = await BrainDatabase.getRawInstance(projectId as any, { readonly: true })
const configuredModel = process.env.BB_PROBE_MODEL ?? "nvidia/nemotron-3.5-embed-8b"
const symbolCount = ((raw.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId) as any)?.c ?? 0)
const spaces = readEmbeddingSpaces(raw, projectId as any)
const plan = planEmbeddingSpaces({ configuredModel, localModel: "local-word-vectors-v3", symbolCount, spaces })

const counts = (raw.prepare("SELECT embedding_model AS m, COUNT(*) AS c FROM brain_semantic_embedding WHERE project_id = ? GROUP BY 1").all(projectId) as any[])
console.log(JSON.stringify({
  symbolCount,
  configuredModel,
  spaces: spaces.map((s: any) => ({ model: s.model, entities: s.entities })),
  rawCounts: counts,
  plan: {
    compareModel: plan.compareModel,
    fallbackDeclared: plan.fallbackDeclared,
    fallbackReason: plan.fallbackReason,
    configuredCoverage: plan.configuredCoverage,
    pendingBackfill: plan.pendingBackfill,
  },
  // What the floor WOULD have to say to block the scan:
  floorSays: plan.compareModel === null ? "blocked (compareModel=null)" : "usable (compareModel set)",
}, null, 2))
