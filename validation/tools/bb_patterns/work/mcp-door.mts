// The real MCP stdio door for bb_patterns: a genuine `bb mcp` child process, an
// initialize handshake, tools/call for one success and one refusal. Not the CLI and
// not an in-process handler call — those are different code paths over the same tool.
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const root = mkdtempSync(path.join(tmpdir(), "bb-patterns-door-"))
mkdirSync(path.join(root, "src"), { recursive: true })
writeFileSync(path.join(root, "src", "app.ts"),
  "export function usedFn(): number { return 1 }\nexport function deadFn(): number { return 2 }\nexport class DeadClass { run(): number { return 3 } }\n")
writeFileSync(path.join(root, "src", "main.ts"),
  'import { usedFn } from "./app"\nexport function entry(): number { return usedFn() }\n')
process.env.BB_DATA_DIR = path.join(REPO, "validation/tools/bb_patterns/bbdata")
process.env.BB_NO_AUTO_REFRESH = "1"

const { getProjectId } = await import(path.join(REPO, "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(REPO, "src/ast/parallel-indexer.ts"))
const projectId = getProjectId(root)
await indexProjectParallel(projectId, root, {})

let failures = 0
const check = (label: string, pass: boolean, detail = "") => {
  console.log(`  ${pass ? "ok" : "FAIL"}: ${label}${detail ? ` — ${detail}` : ""}`)
  if (!pass) failures++
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(REPO, "bin/bb"), "mcp", "--dir", root],
  cwd: REPO,
  stderr: "pipe",
  env: { ...process.env } as Record<string, string>,
})
const client = new Client({ name: "bb-patterns-door", version: "1.0.0" })
const call = async (args: Record<string, unknown>) => {
  const res: any = await client.callTool({ name: "bb_patterns", arguments: args })
  return { text: (res?.content ?? []).map((c: any) => c.text ?? "").join("\n"), isError: res?.isError === true }
}

try {
  await client.connect(transport)
  check("initialize handshake completes", true)

  const list: any = await client.listTools()
  check("tools/list advertises bb_patterns", (list.tools ?? []).some((t: any) => t.name === "bb_patterns"))
  const schema = (list.tools ?? []).find((t: any) => t.name === "bb_patterns")?.inputSchema
  // The advertised schema comes from the BUILT artifact the stdio server actually
  // runs, not from src/. That is the surface a real MCP client sees, so it is the
  // right thing to assert — but `dist/` is rebuilt by the Lead at integration, and a
  // stale build must be reported as a stale build rather than as a source defect.
  // So the assertion states what it read and compares it against BOTH.
  const { descriptor: srcDescriptor } = await import(path.join(REPO, "src/mcp/tools/bb_patterns/descriptor.ts"))
  const srcBudget = (srcDescriptor.inputSchema as any).properties.timeBudgetMs
  const advertisedBudget = schema?.properties?.timeBudgetMs
  const distMatchesSource =
    advertisedBudget?.default === srcBudget.default &&
    advertisedBudget?.minimum === srcBudget.minimum &&
    advertisedBudget?.maximum === srcBudget.maximum
  check(
    distMatchesSource
      ? "the advertised schema publishes timeBudgetMs with its source default and bounds"
      : `the advertised schema matches src/ (advertised default ${advertisedBudget?.default}, source ${srcBudget.default}) — STALE dist/, rebuild at integration`,
    distMatchesSource,
    `advertised=${JSON.stringify(advertisedBudget?.default)}/${advertisedBudget?.minimum}..${advertisedBudget?.maximum} source=${srcBudget.default}/${srcBudget.minimum}..${srcBudget.maximum}`,
  )
  // Independently of the build, the SOURCE contract must carry the documented bounds.
  check("the source descriptor publishes timeBudgetMs bounds 0..600000, default 60000",
    srcBudget.default === 60000 && srcBudget.minimum === 0 && srcBudget.maximum === 600000,
    `${srcBudget.default}/${srcBudget.minimum}..${srcBudget.maximum}`)

  // SUCCESS
  const ok = await call({ scope: "orphaned", limit: 5 })
  check("bb_patterns answers over stdio without isError", !ok.isError, ok.text.slice(0, 120))
  check("the answer carries the census line", /\[scan: \d+ orphan candidate/.test(ok.text), ok.text.split("\n").find((l) => l.startsWith("[scan")) ?? "")
  check("the answer carries the budget declaration", /\[scan-budget: (complete|PARTIAL)/.test(ok.text),
    ok.text.split("\n").find((l) => l.startsWith("[scan-budget"))?.slice(0, 90) ?? "")
  check("the planted dead symbols are reported", /deadFn/.test(ok.text) && /DeadClass/.test(ok.text), ok.text.slice(0, 200))
  check("the used symbol is NOT reported as dead", !/usedFn —/.test(ok.text))
  check("the answer carries provenance", /\[provenance:/.test(ok.text))

  // REFUSAL over the same door
  const bad = await call({ scope: "nonsense-scope" })
  check("an invalid scope is refused with isError:true", bad.isError, bad.text.slice(0, 140))
  check("the refusal names the valid values", /orphaned|all/.test(bad.text), bad.text.slice(0, 140))

  const badBudget = await call({ scope: "orphaned", limit: 2, timeBudgetMs: -1 })
  check("a negative timeBudgetMs is refused with isError:true", badBudget.isError, badBudget.text.slice(0, 140))

  const bigLimit = await call({ scope: "orphaned", limit: 501 })
  check("limit above the maximum is refused with isError:true", bigLimit.isError, bigLimit.text.slice(0, 140))
} catch (error) {
  check("MCP door session", false, error instanceof Error ? error.message : String(error))
} finally {
  try { await client.close() } catch {}
  rmSync(root, { recursive: true, force: true })
}
console.log(failures === 0 ? "\nBB_PATTERNS MCP DOOR: ALL PASS" : `\nBB_PATTERNS MCP DOOR: ${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
