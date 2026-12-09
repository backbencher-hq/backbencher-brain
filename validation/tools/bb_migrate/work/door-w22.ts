// Real MCP stdio door for bb_migrate: one SUCCESS and one REFUSAL, over `bb mcp`.
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const transport = new StdioClientTransport({
  command: "npx", args: ["tsx", "src/mcp/server.ts", "--dir", process.env.MIG_FIXTURE_DIR!],
  env: { ...process.env, BB_DATA_DIR: process.env.BB_DATA_DIR!, BB_NO_AUTO_REFRESH: "1" },
  cwd: process.cwd(),
})
const client = new Client({ name: "mig-w22-door", version: "1.0.0" }, { capabilities: {} })
await client.connect(transport)

let failures = 0
const ok = (m: string) => console.log(`ok   ${m}`)
const fail = (m: string) => { failures++; console.log(`FAIL ${m}`) }

// SUCCESS
const s: any = await client.callTool({ name: "bb_migrate", arguments: { paths: ["src"], targetLanguage: "rust", format: "json" } })
const payload = JSON.parse(s.content[0].text)
if (payload.plans.length > 0) ok(`SUCCESS plan: ${payload.plans.length} plan(s)`)
else fail("SUCCESS: no plans")
const g = payload.dependencyGraph
if (g && typeof g.orderStatement === "string") ok(`SUCCESS declares orderStatement on the wire`)
else fail("SUCCESS: orderStatement absent from the MCP payload")
if (Array.isArray(g?.omittedFromOrder)) ok(`SUCCESS declares omittedFromOrder (${g.omittedFromOrder.length})`)
else fail("SUCCESS: omittedFromOrder absent from the MCP payload")
if (payload.waves.reduce((n: number, w: string[]) => n + w.length, 0) === payload.plans.length) ok("SUCCESS waves carry one label per plan")
else fail("SUCCESS: wave label/plan count mismatch")
const mapped = payload.plans.flatMap((p: any) => p.dependencies).filter((d: any) => d.target)
if (mapped.length) ok(`SUCCESS emits real mappings (${mapped.slice(0, 2).map((d: any) => `${d.source}=>${d.target}`).join(", ")})`)
else fail("SUCCESS: no mapping emitted on a pair that has dictionary rows")

// REFUSAL 1 — an unknown target is a DECLARED per-entry refusal (not isError):
// the ledger records this shape as correct ("unsupported-target, NO PLANS WERE
// PRODUCED, exit 0"), because the request itself is well-formed.
const r: any = await client.callTool({ name: "bb_migrate", arguments: { symbolNames: ["NewServer"], targetLanguage: "klingon", format: "json" } })
const rp = JSON.parse(r.content[0].text)
const refused = (rp.unsupported ?? []).some((u: any) => u.unsupportedReason === "unsupported-target")
if (refused && rp.plans.length === 0 && !rp.unsupported.some((u: any) => u.reason.includes("undefined"))) {
  ok(`REFUSAL (declared): unknown targetLanguage -> unsupported-target, 0 plans, reason "${rp.unsupported[0].reason}"`)
} else fail(`REFUSAL: unknown target not declared (plans=${rp.plans.length}, unsupported=${JSON.stringify(rp.unsupported).slice(0, 120)})`)

// REFUSAL 2 — a MALFORMED request must be an ERROR through the door.
const r2: any = await client.callTool({ name: "bb_migrate", arguments: { symbolNames: ["NewServer"], targetLanguage: "   " } })
if (r2.isError === true) ok("REFUSAL (error): blank targetLanguage isError:true")
else fail(`REFUSAL (error): blank target not an error (isError=${r2.isError})`)

await client.close()
console.log(failures === 0 ? "\nMIG W22 DOOR: ALL PASS" : `\nMIG W22 DOOR: ${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
