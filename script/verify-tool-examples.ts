// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the gate that EXECUTES every example published in the tool registry.
// WHY IT EXISTS — SYS-003. The examples in `documentation.examples` are published verbatim into
//   `docs/tools/<tool>.md` and are the caller-facing guidance. Nothing ran them, so an example
//   could be simultaneously documented and refused by its own tool. It was: ANLZ-001 shipped
//   `{"mode":"impact","limit":50}` in the descriptor and the handler rejects `limit` on `impact`.
//   Every existing gate asserted the examples were PRESENT (`Array.isArray(examples)`,
//   `examples.length >= 1`), never that they WORK. A presence assertion cannot go red on a wrong
//   example, so it is not evidence of anything.
// WHAT IT PROVES — for each example: (1) it passes the SAME argument validation the MCP door
//   applies, (2) the handler accepts it without `isError`, (3) the answer is non-empty. An example
//   that fails any of those is a documentation defect and this gate is red.
// WHAT IT DOES NOT PROVE — that the example's ANSWER is semantically right on a real corpus. That
//   is the owning lane's job (§0.3 of docs/TOOLS-LEDGER.md). This gate proves the published call
//   is executable, which is the minimum a published example must be.
// WHERE ITS EVIDENCE LIVES — validation/release/EXAMPLE-EXECUTION.json
// EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tools/types.ts (`examples`), the per-tool descriptors,
//   script/verify-tool-registry.ts (which checks presence), script/verify-tool-docs.ts (publishes them).
// CONTRACTS IT MUST NOT BREAK — read-only. It never writes the index, never runs a mutating tool
//   (`bb_edit`, `bb_index`, `bb_annotate` are SKIPPED and declared, not silently passed), and exits
//   non-zero only when an example genuinely failed.
// ─────────────────────────────────────────────────────────────────────────────
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..")
const EVIDENCE = path.join(ROOT, "validation", "release", "EXAMPLE-EXECUTION.json")

/** Tools that MUTATE files or the index. Their examples cannot be executed unattended; they are
 *  declared SKIPPED with the reason rather than counted as passes (a silent skip is a false green). */
const MUTATING = new Set(["bb_edit", "bb_index", "bb_annotate"])

interface ExampleRow {
  tool: string
  example: Record<string, unknown>
  status: "PASS" | "FAIL" | "SKIPPED"
  detail: string
}

const rows: ExampleRow[] = []

function buildFixture(): string {
  // The fixture is created under the workspace, never /tmp: this machine wipes /tmp, and a gate
  // that depends on a directory that vanishes is a gate with a random red.
  //
  // It must contain the vocabulary the published examples name — `handleRequest`, `parse`,
  // `handle`, `Helper`, `Warehouse`, `Iterate`, `invoke`, `Widget.render`, and the paths
  // `src/api`, `src/core`, `src/server.ts`. Otherwise every example fails on "not found" and the
  // gate measures the fixture, not the contract.
  const root = mkdtempSync(path.join(ROOT, ".example-fixture-"))
  const write = (rel: string, body: string) => {
    const full = path.join(root, rel)
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, body)
  }
  write(
    "src/app.ts",
    `export function handleRequest(req: { body?: string }): string {
  return req?.body ?? ""
}

export function leaf(): number {
  return 1
}

export class RequestHandler {
  handle(req: { type?: string }): string {
    return this.respond(req)
  }
  private respond(req: { type?: string }): string {
    return req?.type ?? ""
  }
}
`,
  )
  write(
    "src/core/beta.ts",
    `import { leaf } from "../app"

export function alpha(): number {
  return leaf() + 1
}
`,
  )
  // The api surface the paths/symbols examples name.
  write(
    "src/api/handler.ts",
    `import { alpha } from "../core/beta"

export function handle(req: { body?: string }): string {
  return req?.body ?? ""
}

export function parse(input: string): string[] {
  return input.split(",")
}

export function invoke(target: string): string {
  return alpha() + target.length
}

export class Handler {
  run(target: string): string {
    return invoke(target)
  }
}
`,
  )
  write(
    "src/server.ts",
    `import { handleRequest } from "./app"

export function serve(): string {
  return handleRequest({ body: "ok" })
}
`,
  )
  write(
    "src/index.ts",
    `import { serve } from "./server"

export function main(): string {
  return serve()
}
`,
  )
  // Cross-language endpoint names the bb_cross_language examples ask for.
  write(
    "src/warehouse.py",
    `class Warehouse:
    def Iterate(self, items):
        return [self.store(i) for i in items]

    def store(self, item):
        return item
`,
  )
  write(
    "src/widget.ts",
    `export const Widget = {
  render(value: string): string {
    return value
  },
}
`,
  )
  return root
}

async function run(): Promise<void> {
  const { createToolHandlers } = await import("../src/mcp/tool-handlers")
  const { TOOL_DESCRIPTORS } = await import("../src/mcp/tool-registry")
  const { validateToolArguments } = await import("../src/mcp/tool-validation")
  const { getProjectId } = await import("../src/cli/index")
  const { indexProjectParallel, flushBackgroundEmbeddings } = await import("../src/ast/parallel-indexer")
  const { BrainDatabase } = await import("../src/brain/database")

  const fixture = buildFixture()
  const dataDir = path.join(ROOT, ".example-fixture-data")
  mkdirSync(dataDir, { recursive: true })
  process.env.BB_DATA_DIR = dataDir
  process.env.BB_NO_AUTO_REFRESH = "1"

  const projectId = getProjectId(fixture)
  await indexProjectParallel(projectId, fixture, {})
  // A read taken before the indexer's background embedding drain settles attributes the
  // indexer's own writes to the tool being measured. Flush, close, then read.
  await flushBackgroundEmbeddings({ timeoutMs: 5000 })
  BrainDatabase.closeAll()
  await new Promise((resolve) => setTimeout(resolve, 400))

  const handlers = createToolHandlers() as Record<string, (args: any, ctx: any) => Promise<any>>

  for (const descriptor of TOOL_DESCRIPTORS) {
    const examples = descriptor.documentation.examples ?? []
    if (examples.length === 0) {
      rows.push({ tool: descriptor.name, example: {}, status: "SKIPPED", detail: "no documented examples" })
      continue
    }
    for (const example of examples) {
      // An example that embeds a template placeholder (`<projectId>`, `<file>`, …) is caller
      // guidance, not a runnable call: the value must come from an earlier answer. It is declared
      // SKIPPED rather than counted as a pass, so a placeholder can never masquerade as a verified
      // example — and the owning lane still owes it either a runnable form or prose instead.
      if (hasPlaceholder(example)) {
        rows.push({
          tool: descriptor.name,
          example: example as Record<string, unknown>,
          status: "SKIPPED",
          detail: "example contains a template placeholder — not executable as written (declared, not a pass)",
        })
        continue
      }
      if (MUTATING.has(descriptor.name)) {
        rows.push({
          tool: descriptor.name,
          example: example as Record<string, unknown>,
          status: "SKIPPED",
          detail: "mutating tool — example not executed unattended (declared, not a pass)",
        })
        continue
      }
      // (1) the SAME validation the MCP door applies. An example the door refuses is a defect.
      let validated: Record<string, unknown>
      try {
        validated = validateToolArguments(descriptor, example)
      } catch (error) {
        rows.push({
          tool: descriptor.name,
          example: example as Record<string, unknown>,
          status: "FAIL",
          detail: `argument validation refused the published example: ${errorMessage(error)}`,
        })
        continue
      }
      // (2) the handler must not answer with isError.
      const handler = handlers[descriptor.name]
      if (!handler) {
        rows.push({
          tool: descriptor.name,
          example: example as Record<string, unknown>,
          status: "FAIL",
          detail: "no handler is bound to this registered tool",
        })
        continue
      }
      try {
        const answer = await handler(validated, { projectId, projectPath: fixture })
        const text = (answer?.content ?? []).map((c: any) => c.text ?? "").join("\n").trim()
        if (answer?.isError === true) {
          rows.push({
            tool: descriptor.name,
            example: example as Record<string, unknown>,
            status: "FAIL",
            detail: `handler refused the published example: ${text.slice(0, 300)}`,
          })
        } else if (text.length === 0) {
          rows.push({
            tool: descriptor.name,
            example: example as Record<string, unknown>,
            status: "FAIL",
            detail: "handler answered with an empty payload",
          })
        } else {
          rows.push({
            tool: descriptor.name,
            example: example as Record<string, unknown>,
            status: "PASS",
            detail: text.split("\n")[0]?.slice(0, 160) ?? "",
          })
        }
      } catch (error) {
        rows.push({
          tool: descriptor.name,
          example: example as Record<string, unknown>,
          status: "FAIL",
          detail: `handler threw: ${errorMessage(error)}`,
        })
      }
    }
  }

  const passed = rows.filter((r) => r.status === "PASS").length
  const failed = rows.filter((r) => r.status === "FAIL").length
  const skipped = rows.filter((r) => r.status === "SKIPPED").length

  console.log("example execution — every published example must run\n")
  for (const row of rows) {
    const label = `${row.tool} ${JSON.stringify(row.example)}`
    if (row.status === "PASS") console.log(`  ok: ${label}`)
    else if (row.status === "SKIPPED") console.log(`  skip: ${label} — ${row.detail}`)
    else console.log(`  FAIL: ${label} — ${row.detail}`)
  }
  console.log(`\nEXAMPLES: ${passed} passed, ${failed} failed, ${skipped} declared-skipped`)

  mkdirSync(path.dirname(EVIDENCE), { recursive: true })
  writeFileSync(
    EVIDENCE,
    `${JSON.stringify({ generatedAt: new Date().toISOString(), commit: headCommit(), passed, failed, skipped, rows }, null, 2)}\n`,
  )

  try {
    rmSync(fixture, { recursive: true, force: true })
    rmSync(dataDir, { recursive: true, force: true })
  } catch {}

  if (failed > 0) {
    console.log(`\nRED — ${failed} published example(s) do not run. A documented call that the tool refuses is a defect.`)
    process.exit(1)
  }
  console.log("\nGREEN — every published example executes and returns a non-empty answer.")
}

/** True when an example's arguments embed a `<...>` template token rather than a real value. */
function hasPlaceholder(example: Record<string, unknown>): boolean {
  const serialized = JSON.stringify(example)
  return /"[^"]*<[A-Za-z_][A-Za-z0-9_]*>[^"]*"/.test(serialized)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function headCommit(): string {
  try {
    const out = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" })
    return out.stdout.trim()
  } catch {
    return "unknown"
  }
}

await run()
