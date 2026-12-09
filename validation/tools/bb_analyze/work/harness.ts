// harness.ts — one in-process door for bb_analyze measurements: the SAME
// argument validation the MCP server applies, then the SAME handler.
// Not a reimplementation: validateToolArguments + handler are the server's own.
import { getProjectId } from "../../../../src/cli/index"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { TOOL_DESCRIPTORS } from "../../../../src/mcp/tool-registry"
import { validateToolArguments } from "../../../../src/mcp/tool-validation"

export type Answer = {
  ok: boolean
  isError: boolean
  text: string
  json: any | null
  bytes: number
  ms: number
}

const byName = new Map(TOOL_DESCRIPTORS.map((d: any) => [d.name, d]))

export async function callAnalyze(projectDir: string, args: Record<string, unknown>, opts: { raw?: boolean } = {}): Promise<Answer> {
  const handler = (createToolHandlers() as any)["bb_analyze"]
  const descriptor = byName.get("bb_analyze") as any
  const projectId = getProjectId(projectDir)
  const t0 = performance.now()
  let validated: Record<string, unknown>
  try {
    validated = opts.raw ? args : validateToolArguments(descriptor, args)
  } catch (error: any) {
    return { ok: false, isError: true, text: `VALIDATION REFUSED: ${error?.message ?? String(error)}`, json: null, bytes: 0, ms: performance.now() - t0 }
  }
  const res = await handler(validated, { projectId, projectPath: projectDir })
  const text = (res.content ?? []).map((c: any) => c.text).join("\n")
  let json: any | null = null
  try { json = JSON.parse(text) } catch { json = null }
  return { ok: true, isError: res.isError === true, text, json, bytes: Buffer.byteLength(text, "utf8"), ms: performance.now() - t0 }
}

export function pick(json: any, path: string): any {
  let cur = json
  for (const part of path.split(".")) {
    if (cur == null) return undefined
    cur = cur[part]
  }
  return cur
}
