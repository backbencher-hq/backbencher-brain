// A tiny engine probe that prints ONE line of JSON, so a gate can assert on the
// engine's own scan facts without a string-shaped guess.
//
// WHY IT EXISTS. The gate's mutant for the non-code fallback has to put the engine
// in the exact state the fallback branch exists for: a code pool with NOTHING above
// the similarity floor. No natural-language question reliably produces that (the
// code pool usually clears the floor), and "pick a question that works" is how a
// gate becomes a coincidence. `similarityThreshold` is a real engine parameter, so
// setting it above 1.0 puts the engine in the state directly — the honest way to
// test a branch is to satisfy its condition, not to hope for it.
//
// Usage (internal to the gate):
//   npx tsx validation/tools/bb_ask/work/probe-json.mts '{"target":"…","query":"…","threshold":1.01}'
import { getProjectId } from "../../../../src/util/project-id"
import { semanticVectorSearch } from "../../../../src/intelligence/search/semantic-search"

const arg = JSON.parse(process.argv[2] ?? "{}")
const target: string = arg.target ?? process.env.SAMPLEAPP ?? "<corpus-root>/SampleApp"
const query: string = arg.query
const threshold: number | undefined = typeof arg.threshold === "number" ? arg.threshold : undefined

const result = await semanticVectorSearch(getProjectId(target) as any, query, {
  maxResults: 3,
  ...(threshold !== undefined ? { similarityThreshold: threshold } : {}),
})

process.stdout.write(
  JSON.stringify({
    pool: result.scan.pool ?? null,
    poolRows: result.scan.poolRows ?? null,
    scannedRows: result.scan.scannedRows,
    order: result.scan.order ?? null,
    fallbackFromCodePool: result.scan.fallbackFromCodePool ?? false,
    capped: result.scan.capped,
    method: result.metadata.method,
    fallbackReason: result.metadata.fallbackReason ?? null,
    files: result.results.slice(0, 3).map((r) => r.file),
  }) + "\n",
)
