// SWEEP (§0.4): probe bb_ask's routes and refusal surfaces for defects not yet
// in the ledger. Reads only the read-only SampleApp index.
import { quickAnswer } from "../../../../src/intelligence/search/quick-answer"
import { handler } from "../../../../src/mcp/tools/bb_ask/handler"

process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_EMBEDDING_TIMEOUT_MS = process.env.BB_PROBE_WAIT_MS ?? "60000"
const projectId = process.env.BB_PROBE_PROJECT!
const ctx: any = { projectId }
const out: any[] = []

async function probe(label: string, args: any) {
  try {
    const r: any = await (handler as any)(args, ctx)
    const t: string = (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
    out.push({
      label, args,
      route: t.match(/method=([a-z-]+)/)?.[1] ?? null,
      confidence: t.split("\n").find((l) => l.startsWith("confidence:")) ?? null,
      bounds: t.split("\n").find((l) => l.startsWith("[bounds:")) ?? null,
      firstLine: t.split("\n")[0]?.slice(0, 110) ?? null,
    })
  } catch (e: any) {
    out.push({ label, args, threw: (e?.message ?? String(e)).slice(0, 200) })
  }
}

await probe("exact symbol name", { query: "processPayment", limit: 1 })
await probe("exact symbol name + more", { query: "processPayment", limit: 5 })
await probe("aggregate: how many functions", { query: "how many functions are in this project" })
await probe("aggregate: classes", { query: "how many classes are there" })
await probe("nonsense token", { query: "xyzzyplugh" })
await probe("single common word", { query: "function" })
await probe("limit 1 vs 100", { query: "how does the wallet payment flow work", limit: 100 })
await probe("empty-ish punctuation", { query: "???" })
console.log(JSON.stringify(out, null, 2))
