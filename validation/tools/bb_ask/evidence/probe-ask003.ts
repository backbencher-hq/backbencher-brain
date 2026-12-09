// PROBE (ASK-003): what does the TIMEOUT arm publish as comparison facts?
// Runs the REAL bb_ask handler in-process against the read-only SampleApp index.
// Nothing is written; the corpus is never reindexed.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"

process.env.BB_NO_AUTO_REFRESH = "1"
// Force the timeout arm deterministically: the provider's measured latency is
// 5.2-6.0 s, so a 1 ms wait ceiling guarantees nothing was embedded or compared.
if (process.env.BB_PROBE_FORCE_TIMEOUT === "1") process.env.BB_EMBEDDING_TIMEOUT_MS = "1"

const projectId = process.env.BB_PROBE_PROJECT!
const handlers = createToolHandlers()
const res: any = await (handlers as any).bb_ask(
  { query: "how does the wallet payment flow work", limit: 2 },
  { projectId },
)
const text: string = res?.content?.[0]?.text ?? String(res)
console.log(text.split("\n").find((l: string) => l.startsWith("[retrieval:")) ?? "(no retrieval line)")
console.log(text.split("\n").find((l: string) => l.startsWith("[bounds:")) ?? "(no bounds line)")
