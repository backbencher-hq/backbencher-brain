// PROBE (ASK-009): the floor's verdict beside what the scan actually did.
// ONE artifact, both facts: if `compareModel === null` (the floor declaring the
// configured space unusable) coexists with a vector scan that compared rows, the
// floor is a dead enforcement point — computed, never read.
import { planEmbeddingSpaces, readEmbeddingSpaces } from "../../../../src/brain/semantic/embedding-spaces"
import { BrainDatabase } from "../../../../src/brain/database"
import { quickAnswer } from "../../../../src/intelligence/search/quick-answer"

process.env.BB_NO_AUTO_REFRESH = "1"
// Give the provider room to answer, so the scan is not masked by the timeout arm.
process.env.BB_EMBEDDING_TIMEOUT_MS = process.env.BB_PROBE_WAIT_MS ?? "60000"
const projectId = process.env.BB_PROBE_PROJECT!

const raw = await BrainDatabase.getRawInstance(projectId as any, { readonly: true })
const symbolCount = ((raw.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId) as any)?.c ?? 0)
const plan = planEmbeddingSpaces({
  configuredModel: "nvidia/nemotron-3.5-embed-8b",
  localModel: "local-word-vectors-v3",
  symbolCount,
  spaces: readEmbeddingSpaces(raw, projectId as any),
})

const r: any = await quickAnswer(projectId as any, "how does the wallet payment flow work", { limit: 2 } as any)
const facts = r.retrieval ?? {}
const scanned = facts.scannedRows
const out = {
  floor: { compareModel: plan.compareModel, fallbackDeclared: plan.fallbackDeclared, configuredCoverage: plan.configuredCoverage },
  scan: {
    method: facts.method,
    queryModel: facts.queryModel,
    dimension: facts.dimension,
    scannedRows: scanned,
    scanCap: facts.scanCap,
    measured: facts.measured,
    fallbackReason: facts.fallbackReason,
  },
  contradiction: plan.compareModel === null && typeof scanned === "number" && scanned > 0,
}
console.log(JSON.stringify(out, null, 2))
