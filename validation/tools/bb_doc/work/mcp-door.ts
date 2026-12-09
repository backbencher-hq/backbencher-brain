// validation/tools/bb_doc/work/mcp-door.ts — DOC-007: bb_doc through the REAL MCP stdio
// transport (not the CLI, not an in-process handler call), one success and one refusal
// captured for each mode, plus the schema asserted.
//
// Usage: BB_DATA_DIR=<workspace dir> npx tsx validation/tools/bb_doc/work/mcp-door.ts <corpus>
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { writeFileSync, mkdirSync } from "node:fs"
import path from "node:path"

const corpus = process.argv[2]
if (!corpus) { console.error("usage: mcp-door.ts <corpus>"); process.exit(2) }
const REPO = path.resolve(import.meta.dirname, "../../../..")

let checks = 0, passed = 0
const failures: string[] = []
const evidence: any[] = []
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) { passed++; console.log(`  ok: ${label}`) } else { failures.push(label + (detail ? ` — ${detail}` : "")); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const transport = new StdioClientTransport({
  command: "node",
  args: [path.join(REPO, "bin", "bb"), "mcp", "--dir", path.resolve(corpus)],
  env: { ...process.env } as Record<string, string>,
})
const client = new Client({ name: "bb-doc-door", version: "1.0.0" }, { capabilities: {} })
await client.connect(transport)

async function call(args: any): Promise<{ text: string; isError: boolean }> {
  try {
    const r: any = await client.callTool({ name: "bb_doc", arguments: args })
    const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
    return { text, isError: r?.isError === true || r?.isError === "true" }
  } catch (e: any) {
    return { text: e?.message ?? String(e), isError: true }
  }
}

// ── the schema itself ────────────────────────────────────────────────────────
{
  const list: any = await client.listTools()
  const doc = (list.tools ?? []).find((t: any) => t.name === "bb_doc")
  check("bb_doc is advertised over stdio", Boolean(doc))
  const props = Object.keys(doc?.inputSchema?.properties ?? {}).sort()
  check("bb_doc inputSchema is exactly the documented 11 parameters",
    JSON.stringify(props) === JSON.stringify(["audience", "detail", "format", "includeDiagrams", "includeExamples", "includeTests", "limit", "maxTokens", "mode", "refresh", "target"]),
    JSON.stringify(props))
  check("bb_doc requires only `mode`", JSON.stringify(doc?.inputSchema?.required ?? []) === JSON.stringify(["mode"]), JSON.stringify(doc?.inputSchema?.required))
  evidence.push({ schema: doc?.inputSchema })
}

// ── one SUCCESS per mode through the real transport ─────────────────────────
const successCases: Array<[string, any]> = [
  ["symbol", { mode: "symbol", target: "NewArpSpoofer" }],
  ["file", { mode: "file", target: "modules/arp_spoof/arp_spoof.go" }],
  ["module", { mode: "module", target: "modules/arp_spoof" }],
  ["feature", { mode: "feature", target: "NewArpSpoofer" }],
  ["api", { mode: "api" }],
  ["project", { mode: "project" }],
  ["coverage", { mode: "coverage" }],
]
for (const [name, args] of successCases) {
  const { text, isError } = await call(args)
  check(`mode ${name} answers over stdio`, !isError && text.length > 0, text.slice(0, 100))
  check(`mode ${name} cites a source`, /## Sources|"citations"/.test(text) || text.includes("#L"))
  check(`mode ${name} declares its budget`, /\bbudget\b/.test(text))
  evidence.push({ mode: name, answered: !isError, bytes: text.length })
}

// ── ONE REFUSAL per declared refusal class through the same transport ───────
const refusals: Array<[string, any, RegExp]> = [
  ["unknown mode", { mode: "nonsense" }, /mode must be one of/],
  ["missing target", { mode: "symbol" }, /requires target/],
  ["limit out of range", { mode: "project", limit: 0 }, /limit must be a whole number/],
  ["maxTokens out of range", { mode: "project", maxTokens: 999999 }, /maxTokens must be a whole number/],
  ["includeTests on a mode that renders none", { mode: "project", includeTests: true }, /includeTests is accepted for/],
  ["module target matching no indexed file", { mode: "module", target: "no/such/dir" }, /no indexed file matches the module/],
]
for (const [name, args, expected] of refusals) {
  const { text, isError } = await call(args)
  check(`REFUSAL ${name}: refused (isError)`, isError === true, `isError=${isError}`)
  check(`REFUSAL ${name}: the reason is NAMED, not generic`, expected.test(text), text.slice(0, 140))
  evidence.push({ refusal: name, isError, message: text.slice(0, 240) })
}

// ── the answer quality held at the door, not only in-process ────────────────
{
  const { text } = await call({ mode: "project", format: "json", maxTokens: 4000 })
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* reported below */ }
  check("the JSON answer parses at the door", parsed !== null)
  check("the JSON answer carries quality.budget", typeof parsed?.quality?.budget?.estimatedTokens === "number")
  check("the JSON answer's citation ids are unique", parsed ? new Set(parsed.citations.map((c: any) => c.id)).size === parsed.citations.length : false)
  check("every fact cites at least one citation that exists",
    parsed ? parsed.sections.every((s: any) => s.facts.every((f: any) => f.citationIds.length > 0 && f.citationIds.every((id: string) => parsed.citations.some((c: any) => c.id === id)))) : false)
}

await client.close()
const outDir = path.join(REPO, "validation/tools/bb_doc/work/evidence")
mkdirSync(outDir, { recursive: true })
writeFileSync(path.join(outDir, "DOC-007-mcp-door.json"), JSON.stringify({ corpus, checks, passed, failures, evidence }, null, 2))

console.log(`\nMCP DOOR: ${passed}/${checks} checks passed`)
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(`  - ${f}`); console.log("BB_DOC MCP DOOR: FAIL"); process.exit(1) }
console.log("BB_DOC MCP DOOR: PASS")
process.exit(0)
