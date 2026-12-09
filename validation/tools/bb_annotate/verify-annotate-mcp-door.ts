// verify-annotate-mcp-door.ts — §0.2 #3 + §0.9 for bb_annotate.
//
// The generic script/verify-mcp.ts never calls bb_annotate, so it proves nothing about
// this tool. This gate spawns a REAL `bb mcp` over stdio, does the initialize handshake,
// and exercises bb_annotate at the door with BOTH outcomes required:
//   - a SUCCESS: a note written over the wire comes back with stored:true and lands in
//     the store (read back independently through bb_annotations over the same door), and
//   - a REFUSAL: body 2001 chars is refused at the door with a declared message.
// Exit 0 only when every check passes.
//
// Run: BB_DATA_DIR=<workspace> bun run validation/tools/bb_annotate/verify-annotate-mcp-door.ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { mkdirSync, writeFileSync } from "fs"
import path from "path"

let failures = 0
function check(label: string, cond: boolean, detail = ""): void {
  if (cond) console.log(`  ok: ${label}`)
  else { failures++; console.log(`  FAIL: ${label} ${detail}`) }
}

const root = path.resolve("validation/tools/bb_annotate/fixtures/multi")
mkdirSync(path.join(root, "src"), { recursive: true })

const { getProjectId } = await import("../../../src/cli/index")
const { indexProjectParallel } = await import("../../../src/ast/parallel-indexer")
const pid = getProjectId(root)
await indexProjectParallel(pid, root, {})
console.log(`  indexed fixture (${pid.slice(0, 8)}) under BB_DATA_DIR=${process.env.BB_DATA_DIR}`)

const entry = path.resolve("src/mcp/server.ts")
const isBun = typeof Bun !== "undefined"
const transport = new StdioClientTransport({
  command: isBun ? "bun" : "npx",
  args: isBun ? [entry, "--dir", root] : ["tsx", entry, "--dir", root],
  cwd: process.cwd(),
  // BB_DATA_DIR must survive into the child: the SDK's env allowlist drops it.
  env: process.env as Record<string, string>,
  stderr: "pipe",
})
const client = new Client({ name: "annt1-door", version: "1.0.0" }, { capabilities: {} })
await client.connect(transport)
console.log("  connected over stdio")

const tools = await client.listTools()
const names = (tools.tools ?? []).map((t) => t.name)
check("tools/list advertises bb_annotate", names.includes("bb_annotate"), `got ${names.length} tools`)
check("tools/list advertises bb_annotations", names.includes("bb_annotations"))

const call = async (name: string, args: Record<string, unknown>) => {
  const res: any = await client.callTool({ name, arguments: args })
  const text = String(res?.content?.[0]?.text ?? "")
  let json: any = null
  try { json = JSON.parse(text) } catch { /* refusal is plain text */ }
  return { isError: res?.isError === true, text, json }
}

// ── SUCCESS over the wire ────────────────────────────────────────────────────
const ok = await call("bb_annotate", { symbol: "computeTotal", body: "door success note", path: "src/app.ts" })
check("door: bb_annotate success is not an error", !ok.isError, ok.text.slice(0, 200))
check("door: success reports stored:true", ok.json?.stored === true, ok.text.slice(0, 200))
check("door: success reports editor:true for a name+path that agree", ok.json?.surfacing?.editor === true, JSON.stringify(ok.json?.surfacing ?? {}).slice(0, 300))
check("door: provenance recorded as agent", ok.json?.annotation?.author_class === "agent", String(ok.json?.annotation?.author_class))

// Read back through the OTHER door (bb_annotations) — the write and the read must agree.
const back = await call("bb_annotations", { symbol: "computeTotal", path: "src/app.ts" })
check("door: bb_annotations reads the note back", !back.isError && (back.json?.annotations ?? []).some((a: any) => a.body === "door success note"), back.text.slice(0, 300))

// ── REFUSAL over the wire ────────────────────────────────────────────────────
const refusal = await call("bb_annotate", { symbol: "computeTotal", body: "a".repeat(2001) })
check("door: body=2001 is REFUSED", refusal.isError === true, `isError=${refusal.isError} text=${refusal.text.slice(0, 200)}`)
check("door: refusal names the 2000 limit", refusal.text.includes("2000"), refusal.text.slice(0, 200))

// ── provenance cannot be forged at the door ─────────────────────────────────
const forged = await call("bb_annotate", { symbol: "computeTotal", body: "x", authorClass: "human" })
check("door: forged authorClass refused", forged.isError === true, `isError=${forged.isError} text=${forged.text.slice(0, 200)}`)

await client.close()
console.log(failures === 0 ? "ANNOTATE MCP DOOR: ALL PASS" : `ANNOTATE MCP DOOR: ${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
