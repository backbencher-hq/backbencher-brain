// IMP: the FULL parameter matrix, executed through the REAL MCP stdio door
// (spawn `bb mcp`, handshake, tools/call). Not the CLI, not in-process.
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const proj = process.argv[2] ?? "<corpus-root>/SampleApp"
let failures = 0
const check = (label: string, cond: boolean, detail = "") => {
  if (cond) console.log(`  ok: ${label}`)
  else { failures++; console.log(`  FAIL: ${label} ${detail}`) }
}

const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", path.join(ROOT, "src/cli/index.ts"), "mcp", "--dir", proj],
  env: { ...process.env, BB_NO_AUTO_REFRESH: "1" } as Record<string, string>,
  stderr: "ignore",
})
const client = new Client({ name: "imp1-matrix", version: "1.0.0" }, { capabilities: {} })
await client.connect(transport)
await client.listTools()
console.log(`MCP stdio door up (${proj})`)

const call = async (args: Record<string, unknown>) => {
  const res: any = await client.callTool({ name: "bb_impact", arguments: args })
  const txt = res.content.map((c: any) => c.text ?? "").join("\n")
  let json: any = null
  try { json = JSON.parse(txt) } catch { /* error text */ }
  return { isError: res.isError === true, txt, json }
}

// ---- 1. symbol (the only required parameter) ----
console.log("\n== symbol ==")
const base = await call({ symbol: "initialize" })
check("symbol alone answers", !base.isError && base.json?.data?.root?.name === "initialize")
check("summary is first key in the payload", base.txt.startsWith('{\n  "summary"'))
check("rule.relationshipTypes echoed", Array.isArray(base.json?.data?.rule?.relationshipTypes) && base.json.data.rule.relationshipTypes.length === 4)
check("rootMatch present", base.json?.data?.rootMatch?.requested === "initialize")
check("freshness envelope present", typeof base.json?.summary?.freshness === "object")
// `payloadBytes` measures the PAYLOAD the handler serialized. Through the MCP
// door the text travels inside a JSON-RPC frame, which adds a constant envelope
// (~42 bytes: this call is 34,392 bytes of text for a 34,350-byte payload), so
// comparing it to the raw response length measures the transport, not the tool.
// The bracket is asserted in-process where the payload IS the text; here the
// check is that the declaration is a POSITIVE number consistent with the body.
const inProcessBracket = await (async () => {
  const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
  const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
  const h = (createToolHandlers() as any).bb_impact
  const r = await h({ symbol: "initialize" }, { projectPath: proj, projectId: getProjectId(proj) })
  const t = r.content.map((i: any) => i.text).join("\n")
  return { declared: JSON.parse(t).summary.payloadBytes, delivered: t.length }
})()
check("payloadBytes brackets the delivered payload (in-process)", inProcessBracket.declared >= inProcessBracket.delivered, JSON.stringify(inProcessBracket))
check("payloadBytes is a positive number on the wire", typeof base.json?.summary?.payloadBytes === "number" && base.json.summary.payloadBytes > 0)

// ---- 2. aliases ----
console.log("\n== aliases (target / symbolName / query) ==")
for (const alias of ["target", "symbolName", "query"]) {
  const r = await call({ [alias]: "initialize" })
  check(`alias ${alias} == symbol`, !r.isError && r.json?.data?.root?.line === base.json.data.root.line)
}
const conflict = await call({ symbol: "initialize", target: "somethingElse" })
check("conflicting aliases REFUSED", conflict.isError, conflict.txt.slice(0, 80))

// ---- 3. relationshipTypes ----
console.log("\n== relationshipTypes ==")
const callsOnly = await call({ symbol: "initialize", relationshipTypes: ["calls"] })
check("subset accepted and echoed", !callsOnly.isError && JSON.stringify(callsOnly.json?.data?.rule?.relationshipTypes) === '["calls"]')
check("subset returns subset-or-equal", (callsOnly.json?.summary?.shownCount ?? 0) <= (base.json?.summary?.shownCount ?? 0))
const emptyRel = await call({ symbol: "initialize", relationshipTypes: [] })
check("EMPTY list REFUSED", emptyRel.isError, emptyRel.txt.slice(0, 90))
// The vocabulary refusal landed in the shared graph engine with GRPH-002, so
// `bb_impact` now REFUSES an unknown kind too — the old documented limitation
// ("measured as an empty set") is no longer the behaviour and its docs said so.
const bogus = await call({ symbol: "initialize", relationshipTypes: ["knex"] })
check("UNKNOWN kind REFUSED (not an empty set)", bogus.isError && bogus.txt.includes("not a relationship kind"), bogus.txt.slice(0, 90))
check("refusal names the whole vocabulary", bogus.txt.includes("calls") && bogus.txt.includes("part_of"))

// ---- 4. file ----
console.log("\n== file ==")
const goodFile = await call({ symbol: "formatAmount", file: "lib/core/utils/cms_currency.dart" })
check("file picks that copy", !goodFile.isError && goodFile.json?.data?.root?.file === "lib/core/utils/cms_currency.dart")
const otherFile = await call({ symbol: "formatAmount", file: "lib/services/currency/currency_service.dart" })
check("file picks the OTHER copy (no relabel)", !otherFile.isError && otherFile.json?.data?.root?.file === "lib/services/currency/currency_service.dart" && otherFile.json.data.root.line !== goodFile.json.data.root.line)
const badFile = await call({ symbol: "formatAmount", file: "lib/nope/none.dart" })
check("file that identifies nothing REFUSED", badFile.isError)

// ---- 5. refresh ----
console.log("\n== refresh ==")
const rf = await call({ symbol: "initialize", refresh: false })
check("refresh:false accepted", !rf.isError)
const rfTrue = await call({ symbol: "initialize", refresh: true })
check("refresh:true accepted", !rfTrue.isError)

// ---- 6. refusals on everything else ----
console.log("\n== refusals ==")
const missing = await call({})
check("missing symbol REFUSED", missing.isError)
const unknownSym = await call({ symbol: "zzzNoSuchSymbolXyzQqq99" })
check("unknown symbol REFUSED with isError", unknownSym.isError && unknownSym.txt.includes("not found"))
const depth = await call({ symbol: "initialize", maxDepth: 3 })
check("maxDepth (bb_graph's, not this tool's) REFUSED", depth.isError, depth.txt.slice(0, 110))
const scope = await call({ symbol: "initialize", scope: "file" })
check("scope (bb_visualize's) REFUSED", scope.isError)
const badType = await call({ symbol: "initialize", relationshipTypes: "calls" })
check("relationshipTypes as a STRING REFUSED", badType.isError)

// ---- 7. schema is exactly the declared four ----
console.log("\n== schema ==")
const tools: any = await client.listTools()
const impact = tools.tools.find((t: any) => t.name === "bb_impact")
const props = Object.keys(impact.inputSchema.properties).sort()
check("schema properties are exactly symbol/file/relationshipTypes/refresh", JSON.stringify(props) === '["file","refresh","relationshipTypes","symbol"]', JSON.stringify(props))
check("only `symbol` is required", JSON.stringify(impact.inputSchema.required) === '["symbol"]')

await client.close()
console.log(failures === 0 ? "\nIMP MATRIX: ALL PASS" : `\nIMP MATRIX: ${failures} FAILURES`)
process.exitCode = failures === 0 ? 0 : 1
