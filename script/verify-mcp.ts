// verify-mcp.ts — Phase 6 acceptance: spawn `bb mcp`, do the MCP handshake
// (initialize, tools/list, tools/call bb_search + bb_health), assert results.
//   bun run script/verify-mcp.ts      (and npx tsx under Node)
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "fs"
import { tmpdir } from "os"
import path from "path"

let failures = 0
function check(label: string, cond: boolean, detail = "") {
  if (cond) console.log(`  ok: ${label}`)
  else {
    failures++
    console.log(`  FAIL: ${label} ${detail}`)
  }
}
console.log(`runtime: ${process.version} (${typeof Bun !== "undefined" ? "bun" : "node"})`)

// SYS-007 — THE GATE MUST NOT DEPEND ON AN UNDECLARED WRITABLE BB_DATA_DIR.
// Every gate that indexes a fixture used to die with EROFS/ENOENT on
// ~/.bb/projects/<id> in a sandboxed HOME, and an owner had to be told to
// "set BB_DATA_DIR" before the gate meant anything. That is a gate describing
// its environment, not the product. If the caller has not chosen a data dir,
// the gate provisions a private one under the same tmp tree as its fixture and
// says so — so a green run is reproducible with no setup, and an explicit
// caller choice is still honoured.
if (!process.env.BB_DATA_DIR) {
  const dataDir = mkdtempSync(path.join(tmpdir(), "bb-mcp-data-"))
  process.env.BB_DATA_DIR = dataDir
  console.log(`  BB_DATA_DIR not set — using a private data dir for this run (${dataDir})`)
}

// fixture project
const root = mkdtempSync(path.join(tmpdir(), "bb-mcp-fixture-"))
mkdirSync(path.join(root, "src"), { recursive: true })
writeFileSync(
  path.join(root, "src", "app.ts"),
  `export function handleRequest(req: any): string {
  return req?.body ?? ""
}

export class RequestHandler {
  handle(req: any): string {
    return this.respond(req)
  }
  private respond(req: any): string {
    return req?.type ?? ""
  }
}
`,
)

// index it first via the CLI entry
const { getProjectId } = await import("../src/cli/index")
const { indexProjectParallel } = await import("../src/ast/parallel-indexer")
const pid = getProjectId(root)
await indexProjectParallel(pid, root, {})
console.log(`  indexed fixture (${pid.slice(0, 8)})`)

// spawn the MCP server
const entry = path.resolve("src/mcp/server.ts")
const isBun = typeof Bun !== "undefined"
const transport = new StdioClientTransport({
  command: isBun ? "bun" : "npx",
  args: isBun ? [entry, "--dir", root] : ["tsx", entry, "--dir", root],
  cwd: process.cwd(),
  // The gate indexes the fixture under the data dir the TEST process was given.
  // The MCP SDK's default env allowlist drops BB_DATA_DIR, so without this the
  // spawned server looks in the default store and answers "No index found" — a
  // red that describes the harness, not the product.
  env: process.env as Record<string, string>,
  stderr: "pipe",
})
const client = new Client({ name: "verify", version: "1.0.0" })

let serverStderr = ""
transport.onerror = (e) => console.log(`  transport error: ${e}`)
const origSpawn = (transport as any)._process
try {
  await client.connect(transport)
  check("MCP initialize handshake", true)

  const tools = await client.listTools()
  const names = tools.tools.map((t: any) => t.name)
  // The advertised list is a CONTRACT, so it is compared against the registry the
  // server builds it from rather than against a hand-written literal. The literal
  // here said "ten" and listed ten names long after the surface had grown to 16
  // (M22 added bb_index; M28 added graph/impact/cross-language/annotate/
  // annotations), so the check failed on the very list it existed to protect.
  const { PUBLIC_TOOL_DESCRIPTORS } = await import("../src/mcp/tool-registry")
  const registryNames = PUBLIC_TOOL_DESCRIPTORS.map((t) => t.name)
  check(
    "tools/list advertises exactly the registered public tools",
    names.length === registryNames.length && registryNames.every((t) => names.includes(t)),
    `advertised ${names.length} (${names.join(",")}) vs ${registryNames.length} registered`,
  )

  const searchRes: any = await client.callTool({ name: "bb_search", arguments: { query: "handleRequest", limit: 5 } })
  const searchText = (searchRes.content ?? []).map((c: any) => c.text ?? "").join("\n")
  check("bb_search returns the symbol", searchText.includes("handleRequest") && searchText.includes("app.ts"), searchText.slice(0, 120))

  const fileRes: any = await client.callTool({ name: "bb_search", arguments: { mode: "file", filePath: "src/app.ts" } })
  const fileText = (fileRes.content ?? []).map((c: any) => c.text ?? "").join("\n")
  const filePayload = JSON.parse(fileText)
  check("bb_search file mode returns source envelope", filePayload.searchMode === "file" && filePayload.file === "src/app.ts" && filePayload.content.includes("handleRequest"), fileText.slice(0, 160))

  const emptyRes: any = await client.callTool({ name: "bb_search", arguments: { query: "" } })
  const emptyText = (emptyRes.content ?? []).map((c: any) => c.text ?? "").join("\n")
  check("bb_search rejects empty query at MCP boundary", emptyRes.isError === true && emptyText.includes("non-empty query"), emptyText.slice(0, 160))

  const healthRes: any = await client.callTool({ name: "bb_health", arguments: {} })
  const healthText = (healthRes.content ?? []).map((c: any) => c.text ?? "").join("\n")
  check("bb_health returns counts", /symbols=\d+/.test(healthText), healthText.slice(0, 120))

  const selectRes: any = await client.callTool({ name: "bb_search", arguments: { mode: "symbol", symbolName: "handleRequest" } })
  const selectText = (selectRes.content ?? []).map((c: any) => c.text ?? "").join("\n")
  check("bb_search symbol mode extracts the symbol", selectText.includes("handleRequest") && selectText.includes("src/app.ts"), selectText.slice(0, 140))

  // ANLZ-016 — THIS CHECK WAS PASSING ON ITS OWN REFUSAL TEXT.
  //
  // It called `bb_analyze {mode:"callees"}` and asserted
  // `relText.includes('"callees"')`. ANLZ-016 RETIRED `callees` as a duplicate of
  // `bb_graph`, and the retirement message quotes the word: `mode "callees" was
  // RETIRED … Use bb_graph with {"symbol":"<name>","direction":"callees"}`. So the
  // assertion was satisfied by an ERROR answer, and this gate printed
  // `MCP VERIFY: ALL PASS` for a call the tool refused — measured: exit 0 here
  // while the same call through the CLI exited 1. That is §0.3's exact defect
  // ("a gate that passes on its own refusal text, exits 0 on failure").
  //
  // Two fixes, and the second is the one that keeps it honest:
  //  1. exercise a SERVING mode and assert a VALUE a refusal cannot produce —
  //     `stats` answers `symbols=<n>`, and `<n>` is a digit, not a quoted name.
  //  2. assert the RETIREMENT through this same stdio door with `isError` and the
  //     named sibling — never on the mode word alone, which is what fooled the
  //     old check. This is also ANLZ-016's proof that the boundary hook speaks at
  //     the real MCP transport rather than only in-process.
  const relRes: any = await client.callTool({ name: "bb_analyze", arguments: { mode: "stats" } })
  const relText = (relRes.content ?? []).map((c: any) => c.text ?? "").join("\n")
  check(
    "bb_analyze stats returns counts (a VALUE, not a quoted mode name)",
    relRes.isError !== true && /"symbols":\s*\d+/.test(relText),
    relText.slice(0, 140),
  )

  const retiredRes: any = await client.callTool({ name: "bb_analyze", arguments: { mode: "callees", target: "handle" } })
  const retiredText = (retiredRes.content ?? []).map((c: any) => c.text ?? "").join("\n")
  // The refusal is a teaching message, not campaign bookkeeping: it states the
  // boundary ("is not a mode of this tool"), names the sibling door, and carries
  // no internal tracker id (the "RETIRED" wording was removed from user-facing
  // strings — see script/m13/verify-analyze-handler.ts).
  check(
    "bb_analyze REFUSES the retired `callees` mode and names bb_graph",
    retiredRes.isError === true && retiredText.includes("bb_graph") && retiredText.includes("is not a mode of this tool") && !/ANLZ-016|RETIRED/.test(retiredText),
    retiredText.slice(0, 200),
  )

  const askRes: any = await client.callTool({ name: "bb_ask", arguments: { query: "how does the request handler respond" } })
  const askText = (askRes.content ?? []).map((c: any) => c.text ?? "").join("\n")
  check("bb_ask returns an answer", askText.length > 0, askText.slice(0, 140))

  await client.close()
} catch (e) {
  check("MCP session", false, `${(e as Error).message}`)
}

rmSync(root, { recursive: true, force: true })
rmSync(path.dirname((await import("../src/brain/database")).BrainDatabase.getDbPath(pid)), { recursive: true, force: true })
console.log(failures === 0 ? "\nMCP VERIFY: ALL PASS" : `\nMCP VERIFY: ${failures} FAILURES`)
process.exit(failures > 0 ? 1 : 0)
