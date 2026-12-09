// PROBE (ASK-008): why does the honesty gate's "vector path" never run?
// Indexes the SAME kind of fixture the gate builds and reports what the engine
// actually did, so the gate's failures are attributed to a cause and not guessed.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { indexProjectParallel, flushBackgroundEmbeddings } from "../../../../src/ast/parallel-indexer"
import { getProjectId } from "../../../../src/util/project-id"
import { semanticVectorSearch } from "../../../../src/intelligence/search/semantic-search"

process.env.BB_NO_AUTO_REFRESH = "1"
const root = mkdtempSync(path.join(process.env.BB_WS_TMP ?? "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_ask/work", "bb-ask008-"))
const projectId = getProjectId(root)
mkdirSync(path.join(root, "src"), { recursive: true })
const identical = 'export function requestHandler(request: string): string { return request + "handled" }\n'
for (const f of ["alpha", "beta", "delta"]) writeFileSync(path.join(root, "src", `${f}.ts`), identical)
writeFileSync(path.join(root, "src", "gamma.ts"), "export function otherThing(): number { return 42 }\n")
await indexProjectParallel(projectId, root, {})
await flushBackgroundEmbeddings()

const v: any = await semanticVectorSearch(projectId, "request handler")
console.log(JSON.stringify({
  method: v.metadata?.method,
  fallbackReason: v.metadata?.fallbackReason,
  measured: v.comparison?.measured,
  dimension: v.metadata?.dimension,
  queryModel: v.metadata?.queryModel,
  results: v.results?.length,
  similarities: v.results?.map((r: any) => r.similarity),
  discriminative: v.metadata?.discriminative,
}, null, 2))
