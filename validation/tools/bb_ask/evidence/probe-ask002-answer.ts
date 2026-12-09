// PROBE (ASK-002/ASK-001 declaration): what does the answer SAY about a vector
// route that compared 146 of 262,865 symbols and cleared no threshold?
import { quickAnswer } from "../../../../src/intelligence/search/quick-answer"

process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_EMBEDDING_TIMEOUT_MS = process.env.BB_PROBE_WAIT_MS ?? "60000"
const projectId = process.env.BB_PROBE_PROJECT!

const r: any = await quickAnswer(projectId as any, "how does the wallet payment flow work", { limit: 2 } as any)
console.log("--- first 2 answer lines ---")
console.log((r.answer ?? "").split("\n").slice(0, 4).join("\n"))
console.log("--- retrieval ---")
const f = r.retrieval ?? {}
console.log(JSON.stringify({ method: f.method, reason: f.fallbackReason, measured: f.measured, embeddingCoverage: f.embeddingCoverage, libraryCoverage: f.libraryCoverage }, null, 2))
