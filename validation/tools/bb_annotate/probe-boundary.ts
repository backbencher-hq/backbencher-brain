// Boundary enforcement probe for bb_annotate (ANNT-001).
//
// THE PROPERTY: each declared bound is a REFUSAL, never a silent truncation, and the
// boundary is exact — exactly `MAX` accepted, `MAX+1` refused. A note silently truncated
// is corruption the author never sees, so every case asserts BOTH:
//   (a) the tool's verdict (accepted / refused), and
//   (b) what actually landed in the store, read back independently of the tool.
//
// Bounds under test: body 2000, toolIdentity 200, symbol 500, path 1024 (code points).
// Run: BB_DATA_DIR=... npx tsx validation/tools/bb_annotate/probe-boundary.ts
import { getProjectId } from "../../../src/util/project-id"
import { BrainDatabase } from "../../../src/brain/database"

const FIXTURE = "validation/tools/bb_annotate/fixtures/multi"

let passed = 0
let failed = 0
const failures: string[] = []

function check(name: string, ok: boolean, detail: string): void {
  if (ok) {
    passed++
    console.log(`  PASS ${name}`)
  } else {
    failed++
    failures.push(`${name}: ${detail}`)
    console.log(`  FAIL ${name} — ${detail}`)
  }
}

async function main(): Promise<void> {
  const projectId = getProjectId(FIXTURE)
  const raw = await BrainDatabase.getRawInstance(projectId as any)
  console.log(`project ${projectId}  fixture ${FIXTURE}`)

  const { handler } = await import("../../../src/mcp/tools/bb_annotate/handler")

  const call = async (args: any) => {
    const res: any = await handler(args, { projectId })
    const text = String(res?.content?.[0]?.text ?? "")
    const isError = res?.isError === true || res?.is_error === true
    let json: any = null
    try { json = JSON.parse(text) } catch { /* refusal is plain text */ }
    return { text, isError, json }
  }

  // Independent read-back: never trust the tool's own echo of what it stored.
  const storedBody = (symbol: string, path: string | null) => {
    const row = raw
      .prepare(
        "SELECT body FROM brain_annotation WHERE project_id = ? AND symbol_name = ? AND COALESCE(symbol_path,'') = COALESCE(?,'')",
      )
      .get(projectId, symbol, path) as { body: string } | undefined
    return row?.body ?? null
  }

  // ── body bound: 2000 ────────────────────────────────────────────────────────
  console.log("\n[body 2000]")
  const body2000 = "a".repeat(2000)
  {
    const r = await call({ symbol: "computeTotal", body: body2000 })
    check("body=2000 accepted", !r.isError && r.json?.stored === true, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
    const back = storedBody("computeTotal", null)
    check(
      "body=2000 stored at FULL length (no truncation)",
      back !== null && [...back].length === 2000,
      `stored len=${back === null ? "null" : [...back].length}`,
    )
    check("body=2000 echoed body equals input", r.json?.annotation?.body === body2000, "echo differs from input")
  }
  {
    const r = await call({ symbol: "computeTotal", body: "a".repeat(2001) })
    check("body=2001 REFUSED", r.isError === true, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
    const txt = r.text.toLowerCase()
    check("body=2001 refusal NAMES the limit", txt.includes("2000"), `text=${r.text.slice(0, 200)}`)
    check("body=2001 refusal says 'refusal'/'truncation'", txt.includes("refus") || txt.includes("truncat"), `text=${r.text.slice(0, 200)}`)
  }
  {
    // Code-point counting: an astral glyph is ONE character in the declared contract.
    const bodyAstral2000 = "😀".repeat(2000) // 2000 code points, 4000 UTF-16 units
    const r = await call({ symbol: "computeTotal", body: bodyAstral2000 })
    check("body=2000 astral glyphs accepted (code-point counting)", !r.isError, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
    const back = storedBody("computeTotal", null)
    check("astral body stored at 2000 code points", back !== null && [...back].length === 2000, `stored cp=${back === null ? "null" : [...back].length}`)
  }
  {
    const r = await call({ symbol: "computeTotal", body: "😀".repeat(2001) })
    check("body=2001 astral glyphs REFUSED", r.isError === true, `isError=${r.isError}; a UTF-16 length check would see 4002`)
  }
  {
    const r = await call({ symbol: "computeTotal", body: "   \n\t  " })
    check("whitespace-only body REFUSED", r.isError === true, "an empty note must be a refusal, not a no-op")
  }

  // ── toolIdentity bound: 200 ─────────────────────────────────────────────────
  console.log("\n[toolIdentity 200]")
  {
    const ti = "t".repeat(200)
    const r = await call({ symbol: "handleRequest", body: "identity boundary 200", toolIdentity: ti })
    check("toolIdentity=200 accepted", !r.isError && r.json?.stored === true, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
    const row = raw
      .prepare("SELECT tool_identity FROM brain_annotation WHERE project_id = ? AND symbol_name = ? AND COALESCE(symbol_path,'')=''")
      .get(projectId, "handleRequest") as { tool_identity: string } | undefined
    check("toolIdentity=200 stored at FULL length", row?.tool_identity === ti, `stored len=${row?.tool_identity?.length ?? "null"}`)
  }
  {
    const r = await call({ symbol: "handleRequest", body: "too long identity", toolIdentity: "t".repeat(201) })
    check("toolIdentity=201 REFUSED", r.isError === true, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
    check("toolIdentity=201 refusal NAMES 200", r.text.includes("200"), r.text.slice(0, 200))
  }
  {
    const r = await call({ symbol: "handleRequest", body: "control char identity", toolIdentity: "bb\nannotate" })
    check("toolIdentity with line break REFUSED", r.isError === true, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
  }

  // ── symbol bound: 500 ───────────────────────────────────────────────────────
  console.log("\n[symbol 500]")
  {
    const sym = "s".repeat(500)
    const r = await call({ symbol: sym, body: "symbol boundary 500" })
    check("symbol=500 accepted", !r.isError && r.json?.stored === true, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
    check("symbol=500 stored at FULL length", r.json?.annotation?.symbol_name === sym, `stored=${String(r.json?.annotation?.symbol_name).length}`)
  }
  {
    const r = await call({ symbol: "s".repeat(501), body: "symbol boundary 501" })
    check("symbol=501 REFUSED", r.isError === true, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
    check("symbol=501 refusal NAMES 500", r.text.includes("500"), r.text.slice(0, 200))
  }

  // ── path bound: 1024 ────────────────────────────────────────────────────────
  console.log("\n[path 1024]")
  {
    // A long path that does not exist in the index: stored faithfully, declared unmatched.
    const p = "p".repeat(1024)
    const r = await call({ symbol: "OnlyHere", body: "path boundary 1024", path: p })
    check("path=1024 accepted (stored as given, unmatched declared)", !r.isError && r.json?.stored === true, `isError=${r.isError} text=${r.text.slice(0, 300)}`)
    check("path=1024 editor=false declared", r.json?.surfacing?.editor === false, `editor=${r.json?.surfacing?.editor}`)
    const back = raw
      .prepare("SELECT symbol_path FROM brain_annotation WHERE project_id = ? AND symbol_name = 'OnlyHere'")
      .get(projectId) as { symbol_path: string } | undefined
    check("path=1024 stored at FULL length", back?.symbol_path === p, `stored len=${back?.symbol_path?.length ?? "null"}`)
  }
  {
    const r = await call({ symbol: "OnlyHere", body: "path boundary 1025", path: "p".repeat(1025) })
    check("path=1025 REFUSED", r.isError === true, `isError=${r.isError} text=${r.text.slice(0, 200)}`)
    check("path=1025 refusal NAMES 1024", r.text.includes("1024"), r.text.slice(0, 200))
  }

  // ── absent required fields ──────────────────────────────────────────────────
  console.log("\n[required]")
  {
    const r = await call({ body: "no symbol" })
    check("missing symbol REFUSED", r.isError === true, `isError=${r.isError}`)
  }
  {
    const r = await call({ symbol: "OnlyHere" })
    check("missing body REFUSED", r.isError === true, `isError=${r.isError}`)
  }

  console.log(`\nBOUNDARY: ${passed} passed, ${failed} failed`)
  if (failed > 0) {
    console.log("FAILURES:")
    for (const f of failures) console.log(`  - ${f}`)
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(2)
})
