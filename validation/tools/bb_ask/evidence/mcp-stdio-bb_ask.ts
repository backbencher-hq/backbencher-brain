// The REAL MCP stdio door for bb_ask (done-criterion §0.9): one success and one
// refusal, over the same transport an agent host uses. Not the CLI, not an
// in-process handler call. Prints JSON so the evidence is machine-readable.
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import path from "node:path"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const projectDir = process.env.BB_ASK_STDIO_DIR!
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(REPO, "node_modules", "tsx", "dist", "cli.mjs"), path.join(REPO, "src", "cli", "index.ts"), "mcp", "--dir", projectDir],
  env: { ...process.env } as Record<string, string>,
  cwd: REPO,
})
const client = new Client({ name: "bb-ask-stdio", version: "1.0.0" }, { capabilities: {} })
await client.connect(transport)

const text = (r: any) => (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const out: any = { tools: [], success: null, refusal: null }

const list = await client.listTools()
out.tools = list.tools.map((t: any) => t.name).sort()
out.hasBbAsk = out.tools.includes("bb_ask")

// ── SUCCESS: a real question against the read-only corpus ──────────────────
try {
  const r: any = await client.callTool({ name: "bb_ask", arguments: { query: "how does the wallet payment flow work", limit: 2 } })
  const t = text(r)
  out.success = {
    isError: r?.isError === true,
    retrievalLine: t.split("\n").find((l: string) => l.startsWith("[retrieval:")) ?? null,
    boundsLine: t.split("\n").find((l: string) => l.startsWith("[bounds:")) ?? null,
    hasProvenance: t.includes("[provenance:"),
    raw: t.slice(0, 400),
  }
} catch (e: any) {
  out.success = { threw: e?.message ?? String(e) }
}

// ── REFUSAL: limit=0 must be refused by name, never clamped ────────────────
try {
  const r: any = await client.callTool({ name: "bb_ask", arguments: { query: "x", limit: 0 } })
  const t = text(r)
  out.refusal = {
    isError: r?.isError === true,
    refusedByName: t.includes("must be a whole number between 1 and 100"),
    text: t.slice(0, 300),
  }
} catch (e: any) {
  // A hard protocol error is also a refusal, but it must name the reason.
  out.refusal = { threw: e?.message ?? String(e) }
}

console.log(JSON.stringify(out, null, 2))
await client.close()
