import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const transport = new StdioClientTransport({
  command: "npx", args: ["tsx", path.join(ROOT, "src/cli/index.ts"), "mcp", "--dir", "<corpus-root>/SampleApp"],
  env: { ...process.env, BB_NO_AUTO_REFRESH: "1" } as Record<string, string>, stderr: "ignore",
})
const c = new Client({ name: "bytes", version: "1" }, { capabilities: {} })
await c.connect(transport); await c.listTools()
for (const s of ["initialize","formatAmount","copyWith"]) {
  const r: any = await c.callTool({ name: "bb_impact", arguments: { symbol: s } })
  const txt = r.content.map((x: any) => x.text ?? "").join("\n")
  const j = JSON.parse(txt)
  console.log(JSON.stringify({ sym: s, declaredPayloadBytes: j.summary.payloadBytes,
    deliveredChars: txt.length, deliveredBytesUtf8: Buffer.byteLength(txt, "utf8"),
    bracketsChars: j.summary.payloadBytes >= txt.length, bracketsUtf8: j.summary.payloadBytes >= Buffer.byteLength(txt,"utf8") }))
}
// and the knex case in detail
const k: any = await c.callTool({ name: "bb_impact", arguments: { symbol: "initialize", relationshipTypes: ["knex"] } })
console.log("\nknex isError:", k.isError, "\n", k.content.map((x:any)=>x.text).join("\n").slice(0,300))
await c.close()
