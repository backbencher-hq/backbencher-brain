// validation/tools/bb_cross_language/work/mcp-door-xlng.ts
//
// Done-criterion §0.2 #3 and §0.9: exercise `bb_cross_language` through the REAL
// MCP stdio door — a spawned `bb mcp` server, the initialize handshake, and
// callTool over the wire — not the CLI and not an in-process handler.
//
// One SUCCESS and one REFUSAL, plus the fields this campaign's fixes added, so
// the door capture proves the fixes are live on the surface an agent actually
// uses rather than only in the handler.
//
// Run:
//   BB_DATA_DIR=validation/tools/bb_cross_language/bbdata \
//     npx tsx validation/tools/bb_cross_language/work/mcp-door-xlng.ts

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const PROJECT = join(ROOT, "validation", "tools", "bb_cross_language", "door-fixture")

let checks = 0
let passed = 0
const failures: string[] = []
const check = (label: string, ok: boolean, detail = "") => {
  checks++
  if (ok) passed++
  else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// `bin/bb` runs the compiled `dist/`, which is STALE — a door proof against it
// would certify yesterday's code. Spawn the SOURCE entry through tsx instead, so
// the transport exercises the bytes this campaign changed.
const transport = new StdioClientTransport({
  command: join(ROOT, "node_modules", ".bin", "tsx"),
  args: [join(ROOT, "src", "cli", "index.ts"), "mcp", "--dir", PROJECT],
  cwd: PROJECT,
  env: { ...process.env, BB_NO_AUTO_REFRESH: "1" },
  stderr: "pipe",
})
const client = new Client({ name: "xlng-door", version: "1.0.0" })
let stderr = ""
;(transport as any).stderr?.on?.("data", (d: Buffer) => (stderr += d.toString()))

async function call(name: string, args: Record<string, unknown> = {}) {
  const res: any = await client.callTool({ name, arguments: args })
  const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* a refusal is text */ }
  return { text, parsed, isError: res?.isError ?? false }
}

try {
  await client.connect(transport)
  const tools = await client.listTools()
  check("D0: the door advertises bb_cross_language", tools.tools.some((t: any) => t.name === "bb_cross_language"), `tools=${tools.tools.length}`)

  // ── SUCCESS: a real symbol on this repo's own index ──────────────────────
  const ok = await call("bb_cross_language", { symbol: "doorTarget" })
  check("D1: a real call succeeds over stdio (not an error envelope)", ok.isError === false, `text=${ok.text.slice(0, 100)}`)
  check("D2: and returns the answer envelope, not a refusal", ok.parsed !== null, `text=${ok.text.slice(0, 100)}`)
  check(
    "D3: with the XLNG-002 resolution block naming the ladder rung",
    ok.parsed?.resolution?.match === "exact" && typeof ok.parsed?.resolvedName === "string",
    `resolution=${JSON.stringify(ok.parsed?.resolution)}`,
  )
  check(
    "D4: and the XLNG-005 reconciled availability (store count + phase claim)",
    typeof ok.parsed?.availability?.projectFlaggedEdges === "number" &&
      "phaseRecordFlaggedEdges" in (ok.parsed?.availability ?? {}),
    `availability=${JSON.stringify(ok.parsed?.availability)?.slice(0, 140)}`,
  )
  check(
    "D5: and the XLNG-006 consistency declaration",
    ok.parsed?.consistency !== undefined && "observedStoreWriteAt" in (ok.parsed?.consistency ?? {}),
    `consistency=${JSON.stringify(ok.parsed?.consistency)?.slice(0, 140)}`,
  )

  // ── REFUSAL: a name that misses all five ladder rungs ────────────────────
  const bad = await call("bb_cross_language", { symbol: "zzzNoSuchSymbolXyzQqq99" })
  check("D6: an absent name is refused at the door", bad.isError === true, `isError=${bad.isError}`)
  check(
    "D7: and the refusal names the accepted forms (XLNG-004)",
    /Accepted name forms/.test(bad.text) && /containment/.test(bad.text),
    `text=${bad.text.slice(0, 140)}`,
  )

  // ── REFUSAL: a bad limit, through the door's own validation ──────────────
  const limit = await call("bb_cross_language", { symbol: "doorTarget", limit: 0 })
  check("D8: limit:0 is refused (not clamped)", limit.isError === true, `text=${limit.text.slice(0, 100)}`)

  // ── REFUSAL: an alias conflict ───────────────────────────────────────────
  const conflict = await call("bb_cross_language", { symbol: "doorTarget", target: "otherName" })
  check("D9: an alias conflict is refused", conflict.isError === true, `text=${conflict.text.slice(0, 100)}`)
} finally {
  await client.close().catch(() => {})
}

if (stderr.trim()) console.log(`\n[server stderr, ${stderr.trim().split("\n").length} line(s)]`)
console.log(`\nMCP DOOR (bb_cross_language): ${passed}/${checks} checks passed`)
if (failures.length > 0) {
  console.log(`MCP DOOR: RED — ${failures.length} failing check(s)`)
  process.exit(1)
}
console.log("MCP DOOR: ALL PASS")
