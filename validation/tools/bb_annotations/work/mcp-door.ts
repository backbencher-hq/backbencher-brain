// validation/tools/bb_annotations/work/mcp-door.ts
//
// The REAL MCP stdio door for bb_annotations (done-criterion §0.2 #3): spawn a
// real `bb mcp` process, do the initialize handshake, tools/list, then drive
// bb_annotate + bb_annotations through `tools/call` — one SUCCESS and one
// REFUSAL each, plus the full option matrix. Nothing here calls the handler
// in-process; if the tool were not wired to the server this file fails.
//
// Run: BB_DATA_DIR=<ws> npx tsx validation/tools/bb_annotations/work/mcp-door.ts
// Evidence: validation/tools/bb_annotations/results/MCP-DOOR.json
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const LANE = join(ROOT, "validation", "tools", "bb_annotations")
const DATA_DIR = join(LANE, "bbdata-door")
const FIXTURE = join(LANE, "fixtures", "deep")
rmSync(DATA_DIR, { recursive: true, force: true })
mkdirSync(DATA_DIR, { recursive: true })

const { getProjectId } = await import(join(ROOT, "src", "util", "project-id.ts"))
const { indexProjectParallel } = await import(join(ROOT, "src", "ast", "parallel-indexer.ts"))
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js")
const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js")

const projectId = getProjectId(FIXTURE)
await (indexProjectParallel as any)(projectId, FIXTURE, {})

// `--dir` is a SERVER flag (it scopes which project the session answers about),
// not a tool argument — passing it to `tools/call` is correctly refused as an
// unknown option. This is the same shape script/verify-mcp.ts uses.
const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", join(ROOT, "src", "cli", "index.ts"), "mcp", "--dir", FIXTURE],
  cwd: ROOT,
  env: { ...process.env, BB_DATA_DIR: DATA_DIR, BB_NO_AUTO_REFRESH: "1" } as Record<string, string>,
})
const client = new Client({ name: "bb-annotations-door", version: "1.0.0" }, { capabilities: {} })
await client.connect(transport)

const checks: Array<{ name: string; ok: boolean; detail?: unknown }> = []
const check = (name: string, ok: boolean, detail?: unknown) => {
  checks.push({ name, ok: ok === true, detail })
  if (!ok) console.log(`  FAIL: ${name} — ${JSON.stringify(detail ?? "").slice(0, 400)}`)
}
async function call(tool: string, args: Record<string, unknown>) {
  const result: any = await client.callTool({ name: tool, arguments: args })
  const text = result?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: result?.isError === true, parsed, text }
}

// ── the surface advertises exactly the 16 tools, including this pair ────────
const tools: any = await client.listTools()
const names = (tools.tools ?? []).map((t: any) => t.name).sort()
check("tools/list advertises exactly 16 tools", names.length === 16, names)
check("the read tool is on the wire under its registered name", names.includes("bb_annotations"), names)
const readSchema = (tools.tools ?? []).find((t: any) => t.name === "bb_annotations")
const schemaProps = Object.keys(readSchema?.inputSchema?.properties ?? {}).sort()
const doorSchemaProps = schemaProps.filter((p) => p !== "dir")
check("the wire schema carries exactly the four documented options", JSON.stringify(doorSchemaProps) === JSON.stringify(["includeNameLevel", "limit", "path", "symbol"]), doorSchemaProps)

// ── SUCCESS 1: a write through the real door, read back through the real door ─
const write = await call("bb_annotate", { symbol: "Widget.render", path: "./src/gamma.ts", body: "door round-trip body — 😀 and **bold**", toolIdentity: "mcp-door" })
check("bb_annotate stores through the real stdio door", write.isError === false && write.parsed?.stored === true, write.parsed ?? write.text)
const read = await call("bb_annotations", { symbol: "Widget.render", path: "src/gamma.ts" })
check("bb_annotations answers through the real stdio door", read.isError === false && read.parsed?.count === 1, read.parsed ?? read.text)
const row = (read.parsed?.annotations ?? [])[0]
check("the door round trip preserves the body byte for byte", row?.body === "door round-trip body — 😀 and **bold**", row?.body)
check("the door round trip preserves the provenance", row?.author_class === "agent" && row?.tool_identity === "mcp-door", row)
check("the door canonicalizes the ./ spelling that was written", row?.symbol_path === "src/gamma.ts", row?.symbol_path)
check("the answer declares its bound at the door", typeof read.parsed?.count === "number" && typeof read.parsed?.totalCountIfKnown === "number" && read.parsed?.truncated === false, { count: read.parsed?.count, total: read.parsed?.totalCountIfKnown })
check("the answer declares the path resolved at the door", read.parsed?.pathResolved === true, read.parsed?.pathResolved)

// ── SUCCESS 2: the declared absence and the unchecked path, at the door ──────
const absent = await call("bb_annotations", { symbol: "NeverAnnotated" })
check("an unannotated symbol is a DECLARED absence at the door, not an error", absent.isError === false && absent.parsed?.declaredAbsent === true && absent.parsed?.count === 0, absent.parsed)
const uncheckedPath = await call("bb_annotations", { path: "src\\windows-style\\unknown.ts" })
check("an unknown path is reported UNCHECKED at the door, not silently empty", uncheckedPath.isError === false && /UNCHECKED/.test(String(uncheckedPath.parsed?.absenceNote)) && uncheckedPath.parsed?.pathResolved === false, { note: uncheckedPath.parsed?.absenceNote, resolved: uncheckedPath.parsed?.pathResolved })

// ── REFUSAL 1 and 2, through the real door ──────────────────────────────────
const refusalLimit = await call("bb_annotations", { limit: 500 })
check("a limit above the declared cap is REFUSED at the door", refusalLimit.isError === true && /between 1 and 200/.test(refusalLimit.text), refusalLimit.text.slice(0, 200))
const refusalOption = await call("bb_annotations", { bogusOption: true })
check("an unknown option is REFUSED at the door with the accepted set named", refusalOption.isError === true && /unknown or irrelevant options.*accepted options/.test(refusalOption.text), refusalOption.text.slice(0, 240))
const refusalAlias = await call("bb_annotations", { symbol: "Widget.render", target: "duplicate" })
check("a conflicting alias pair is REFUSED at the door", refusalAlias.isError === true, refusalAlias.text.slice(0, 200))
const refusalFractional = await call("bb_annotations", { limit: 2.5 })
check("a fractional limit is REFUSED at the door", refusalFractional.isError === true && /whole number/.test(refusalFractional.text), refusalFractional.text.slice(0, 200))

// ── the full option matrix at the door: each effect or its named refusal ─────
const matrix: Array<[string, Record<string, unknown>]> = [
  ["symbol", { symbol: "Widget.render" }],
  ["path", { path: "src/alpha.ts" }],
  ["limit", { limit: 1 }],
  ["includeNameLevel", { path: "src/alpha.ts", includeNameLevel: true }],
  ["alias target", { target: "Widget.render" }],
  ["alias query", { query: "Widget.render" }],
  ["mode (absent from this tool)", { mode: "annotate" }],
]
const matrixResults: any[] = []
for (const [label, args] of matrix) {
  const answer = await call("bb_annotations", args)
  matrixResults.push({ label, isError: answer.isError, count: answer.parsed?.count, text: answer.isError ? answer.text.slice(0, 120) : undefined })
  if (label === "mode (absent from this tool)") {
    check("the tool's nominal mode label is REFUSED as an option at the door", answer.isError === true && /unknown or irrelevant options: mode/.test(answer.text), answer.text.slice(0, 200))
  } else {
    check(`the door executes ${label}`, answer.isError === false && typeof answer.parsed?.count === "number", { label, text: answer.text.slice(0, 160) })
  }
}

// ── truncation at the door, with more notes than one page ──────────────────
for (let i = 0; i < 60; i++) await call("bb_annotate", { symbol: `Door${String(i).padStart(2, "0")}`, body: `door note ${i}`, toolIdentity: "mcp-door" })
const truncated = await call("bb_annotations", { limit: 10 })
check("the real door declares its truncation", truncated.parsed?.count === 10 && truncated.parsed?.truncated === true && truncated.parsed?.totalCountIfKnown > 10, { count: truncated.parsed?.count, total: truncated.parsed?.totalCountIfKnown, truncated: truncated.parsed?.truncated })
check("the real door's truncation reason names an action", /raise limit \(max 200\) or narrow the filter/.test(String(truncated.parsed?.truncationReason)), truncated.parsed?.truncationReason)

await client.close()

const passed = checks.filter((c) => c.ok).length
const failed = checks.filter((c) => !c.ok)
const summary = {
  schemaVersion: 1,
  tool: "bb_annotations",
  door: "real MCP stdio (bb mcp over StdioClientTransport)",
  generatedAt: new Date().toISOString(),
  fixture: FIXTURE,
  projectId,
  checks: checks.length,
  passed,
  failed: failed.length,
  failures: failed,
  successesObserved: checks.filter((c) => c.ok && /SUCCESS|executes|declares|preserves|canonicalizes|advertises|answers|stores/.test(c.name)).length,
  refusalsObserved: checks.filter((c) => c.ok && /REFUSED/.test(c.name)).length,
  matrix: matrixResults,
  status: failed.length === 0 ? "verified" : "failed",
}
mkdirSync(join(LANE, "results"), { recursive: true })
writeFileSync(join(LANE, "results", "MCP-DOOR.json"), JSON.stringify(summary, null, 2) + "\n")
console.log(JSON.stringify(summary, null, 2))
if (failed.length > 0) process.exitCode = 1
