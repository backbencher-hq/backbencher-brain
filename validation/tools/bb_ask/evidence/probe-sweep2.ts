import { handler } from "../../../../src/mcp/tools/bb_ask/handler"
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_EMBEDDING_TIMEOUT_MS = "60000"
const ctx: any = { projectId: process.env.BB_PROBE_PROJECT! }
const r: any = await (handler as any)({ query: process.argv[2] ?? "???", limit: 5 }, ctx)
console.log((r?.content ?? []).map((c: any) => c.text ?? "").join("\n"))
