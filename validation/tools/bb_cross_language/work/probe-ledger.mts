// validation/tools/bb_cross_language/work/probe-ledger.mts
//
// Read-only probe against the SHARED SampleApp index (no writes, no reindex): it
// calls the real bb_cross_language handler for the names carried by the four
// stored is_cross_language=1 rows and prints the fields each ledger row is about.
//
// Run:
//   BB_DATA_DIR=<corpus-root>/.bb BB_NO_AUTO_REFRESH=1 \
//     npx tsx validation/tools/bb_cross_language/work/probe-ledger.mts
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const PROJECT = "7baab08fedaf7aa67a927f3908243a282e890c15"

process.env.BB_NO_AUTO_REFRESH = "1"

// The names carried by the four stored cross-language rows in the agent-domain store.
const NAMES = process.argv.slice(2).length > 0
  ? process.argv.slice(2)
  : ["QueryRouter", "norm", "DB_PATH", "_val", "processPayment", "Class.method", "zzzNoSuchSymbolXyz"]

async function main(): Promise<void> {
  const { createToolHandlers } = await import(join(ROOT, "src", "mcp", "tool-handlers.ts"))
  const handlers = createToolHandlers() as Record<string, (a: any, c: any) => Promise<any>>
  const h = handlers["bb_cross_language"]
  if (!h) { console.log(JSON.stringify({ error: "handler missing" })); process.exit(2) }
  const out: any[] = []
  for (const name of NAMES) {
    const t0 = Date.now()
    const res: any = await h({ symbol: name }, { projectId: PROJECT })
    const ms = Date.now() - t0
    const text: string = res?.content?.[0]?.text ?? ""
    let parsed: any = null
    try { parsed = JSON.parse(text) } catch { /* refusal text */ }
    out.push({
      name,
      ms,
      isError: res?.isError === true,
      raw: parsed === null ? text : undefined,
      fields: parsed === null ? undefined : {
        factCount: parsed.factCount,
        storedRowCount: parsed.storedRowCount,
        nameOnlyCandidateCount: parsed.nameOnlyCandidateCount,
        pairlessRowNote: parsed.pairlessRowNote,
        callSiteLines: [...parsed.facts ?? [], ...parsed.memberFacts ?? []].map((f: any) => f.callSiteLine),
        copyCount: parsed.copyCount,
      },
    })
  }
  console.log(JSON.stringify(out, null, 2))
}
await main()
