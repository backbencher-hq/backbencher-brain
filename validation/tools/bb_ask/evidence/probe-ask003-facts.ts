// PROBE (ASK-003): the MACHINE-READABLE retrieval facts on the timeout arm.
// The defect was that `embeddingCoverage` published {embedded:0, symbols:262865,
// ratio:0} — a measured-looking 0% — where no comparison ran. It must now be ABSENT.
import { quickAnswer } from "../../../../src/intelligence/search/quick-answer"

process.env.BB_NO_AUTO_REFRESH = "1"
if (process.env.BB_PROBE_FORCE_TIMEOUT === "1") process.env.BB_EMBEDDING_TIMEOUT_MS = "1"
const projectId = process.env.BB_PROBE_PROJECT! as any

const r: any = await quickAnswer(projectId, "how does the wallet payment flow work", { limit: 2 } as any)
const facts = r.retrieval ?? {}
console.log(JSON.stringify({
  method: facts.method,
  fallbackReason: facts.fallbackReason,
  embeddingTimedOut: facts.embeddingTimedOut,
  measured: facts.measured,
  embeddingCoverage: facts.embeddingCoverage ?? null,
  embeddingCoverageKeyPresent: Object.prototype.hasOwnProperty.call(facts, "embeddingCoverage"),
  libraryCoverage: facts.libraryCoverage ?? null,
}, null, 2))
