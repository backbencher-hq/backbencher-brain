// verify-annotate-deep.ts — the deep gate for bb_annotate.
//
// Covers the properties this lane's ledger rows claim, each with a check that CAN fail:
//   D1 boundary enforcement  — 2000/200/500/1024 accepted at the limit, +1 refused, and
//                              the stored value is FULL length (no silent truncation)
//   D2 identity/idempotence  — same author twice = one row, replaced note reported;
//                              two author classes = two rows
//   D3 path canonicalization — src/a.ts, ./src/a.ts and the absolute path are ONE note;
//                              a whitespace-padded spelling is the SAME location too
//   D4 surfacing honesty     — a name indexed only in another file reports editor:false
//                              with the reason; an absent name reports no surface
//   D5 provenance            — authorClass is not accepted as an input
//
// Run: BB_DATA_DIR=<workspace> npx tsx validation/tools/bb_annotate/verify-annotate-deep.ts
import { getProjectId } from "../../../src/util/project-id"
import { BrainDatabase } from "../../../src/brain/database"
import path from "path"
import { validateToolArguments } from "../../../src/mcp/tool-validation"
import { descriptor } from "../../../src/mcp/tools/bb_annotate/descriptor"

const FIXTURE = "validation/tools/bb_annotate/fixtures/multi"
let passed = 0
const failed: string[] = []
function check(name: string, ok: boolean, detail = ""): void {
  if (ok) { passed++; console.log(`  ok: ${name}`) }
  else { failed.push(name); console.log(`  FAIL: ${name} ${detail}`) }
}

async function main(): Promise<void> {
  const projectId = getProjectId(FIXTURE)
  const raw = await BrainDatabase.getRawInstance(projectId as any)
  const { handler } = await import("../../../src/mcp/tools/bb_annotate/handler")
  const call = async (args: any) => {
    const r: any = await handler(args, { projectId })
    let json: any = null
    try { json = JSON.parse(String(r?.content?.[0]?.text ?? "")) } catch { /* refusal text */ }
    return { isError: r?.isError === true, text: String(r?.content?.[0]?.text ?? ""), json }
  }
  const rowsAt = (symbol: string) =>
    raw.prepare("SELECT symbol_path, body FROM brain_annotation WHERE project_id=? AND symbol_name=?").all(projectId, symbol) as any[]

  // ── D1 boundary ────────────────────────────────────────────────────────────
  console.log("\nD1 boundary enforcement")
  {
    const b = await call({ symbol: "computeTotal", body: "b".repeat(2000) })
    check("body 2000 accepted", !b.isError && b.json?.stored === true, b.text.slice(0, 120))
    const r = await call({ symbol: "computeTotal", body: "b".repeat(2001) })
    check("body 2001 refused", r.isError && r.text.includes("2000"), r.text.slice(0, 120))
    const stored = (rowsAt("computeTotal").find((x) => x.symbol_path === null)?.body ?? "")
    check("body stored at full 2000 (no truncation)", [...stored].length === 2000, `stored=${[...stored].length}`)
  }
  {
    const ok = await call({ symbol: "handleRequest", body: "id200", toolIdentity: "t".repeat(200) })
    check("toolIdentity 200 accepted", !ok.isError, ok.text.slice(0, 120))
    const bad = await call({ symbol: "handleRequest", body: "id201", toolIdentity: "t".repeat(201) })
    check("toolIdentity 201 refused", bad.isError && bad.text.includes("200"), bad.text.slice(0, 120))
    const ctl = await call({ symbol: "handleRequest", body: "ctl", toolIdentity: "a\nb" })
    check("toolIdentity control char refused", ctl.isError, ctl.text.slice(0, 120))
  }
  {
    const ok = await call({ symbol: "s".repeat(500), body: "sym500" })
    check("symbol 500 accepted", !ok.isError, ok.text.slice(0, 120))
    const bad = await call({ symbol: "s".repeat(501), body: "sym501" })
    check("symbol 501 refused", bad.isError && bad.text.includes("500"), bad.text.slice(0, 120))
  }
  {
    const ok = await call({ symbol: "OnlyHere", body: "path1024", path: "p".repeat(1024) })
    check("path 1024 accepted", !ok.isError, ok.text.slice(0, 120))
    const bad = await call({ symbol: "OnlyHere", body: "path1025", path: "p".repeat(1025) })
    check("path 1025 refused", bad.isError && bad.text.includes("1024"), bad.text.slice(0, 120))
  }
  {
    const empty = await call({ symbol: "computeTotal", body: "   " })
    check("whitespace-only body refused", empty.isError, empty.text.slice(0, 120))
  }

  // ── D2 identity / idempotence ──────────────────────────────────────────────
  console.log("\nD2 identity and idempotence")
  {
    raw.prepare("DELETE FROM brain_annotation WHERE symbol_name='compute_total'").run()
    const a = await call({ symbol: "compute_total", body: "one" })
    const b = await call({ symbol: "compute_total", body: "two" })
    check("second same-author write reports replaced previous body", b.json?.replaced?.previousBody === "one", JSON.stringify(b.json?.replaced ?? {}).slice(0, 200))
    check("second same-author write keeps ONE row", rowsAt("compute_total").length === 1, `rows=${rowsAt("compute_total").length}`)
    check("replacement keeps the same id", a.json?.annotation?.id === b.json?.annotation?.id, "id changed across a re-annotation")
    raw.prepare("INSERT INTO brain_annotation (id,project_id,symbol_name,symbol_path,author_class,tool_identity,body,time_created,time_updated) VALUES ('g-human',?,'compute_total',NULL,'human','person','the human view',1,1)").run(projectId)
    const c = await call({ symbol: "compute_total", body: "three" })
    check("agent re-write leaves the human note intact (two authors, two rows)", rowsAt("compute_total").length === 2, `rows=${rowsAt("compute_total").length}`)
    check("agent re-write did NOT report replacing the human note", c.json?.replaced?.previousBody === "two", JSON.stringify(c.json?.replaced ?? {}).slice(0, 200))
  }

  // ── D2b identity takeover (ANNT-005) ───────────────────────────────────────
  console.log("\nD2b a different tool cannot silently take over a note")
  {
    raw.prepare("DELETE FROM brain_annotation WHERE symbol_name='Ledger'").run()
    const first = await call({ symbol: "Ledger", body: "the same words", toolIdentity: "agent-A" })
    check("first write has no replaced block", first.json?.replaced === undefined, JSON.stringify(first.json?.replaced ?? {}).slice(0, 160))
    // Same body, DIFFERENT tool: the row's attribution moves, so this IS a replacement.
    const second = await call({ symbol: "Ledger", body: "the same words", toolIdentity: "agent-B" })
    check("identity change IS reported as a replacement", second.json?.replaced !== undefined, "a different tool took over the note with no replaced block")
    check("replacement names the previous author", second.json?.replaced?.toolIdentity === "agent-A", String(second.json?.replaced?.toolIdentity))
    check("replacement flags identityChanged", second.json?.replaced?.identityChanged === true, String(second.json?.replaced?.identityChanged))
    check("replacement carries the previous body", second.json?.replaced?.previousBody === "the same words", String(second.json?.replaced?.previousBody))
    // An identical re-write by the SAME tool stays a quiet no-op.
    const third = await call({ symbol: "Ledger", body: "the same words", toolIdentity: "agent-B" })
    check("identical re-write by the SAME tool is a quiet no-op", third.json?.replaced === undefined, "an unchanged re-write should not claim a replacement")
  }

  // ── D3 path canonicalization ───────────────────────────────────────────────
  console.log("\nD3 path canonicalization")
  {
    raw.prepare("DELETE FROM brain_annotation WHERE symbol_name='Shared'").run()
    const abs = path.resolve(FIXTURE, "src/app.ts")
    const a = await call({ symbol: "Shared", body: "spelling A", path: "src/app.ts" })
    const b = await call({ symbol: "Shared", body: "spelling B", path: "./src/app.ts" })
    const c = await call({ symbol: "Shared", body: "spelling C", path: abs })
    check("relative spelling resolved", a.json?.surfacing?.editor === true, JSON.stringify(a.json?.surfacing ?? {}).slice(0, 200))
    check("./ spelling resolved to the same note", b.json?.annotation?.id === a.json?.annotation?.id, "./src/app.ts produced a different location")
    check("absolute spelling resolved to the same note", c.json?.annotation?.id === a.json?.annotation?.id, "absolute path produced a different location")
    check("three spellings = ONE row", rowsAt("Shared").length === 1, `rows=${rowsAt("Shared").length}`)
    check("stored under the index's own spelling", rowsAt("Shared")[0]?.symbol_path === "src/app.ts", String(rowsAt("Shared")[0]?.symbol_path))

    // D3b: a whitespace-padded spelling must not create a second, invisible location.
    const padded = await call({ symbol: "Shared", body: "padded", path: "  src/app.ts  " })
    check("padded spelling is the SAME location (trimmed like `symbol`)", padded.json?.annotation?.id === a.json?.annotation?.id, `padded produced a second location: ${JSON.stringify(rowsAt("Shared").map((r) => r.symbol_path))}`)
    check("padded spelling resolves to the indexed file", padded.json?.surfacing?.editor === true, JSON.stringify(padded.json?.surfacing ?? {}).slice(0, 200))
    check("padded spelling leaves ONE row for the file", rowsAt("Shared").length === 1, `rows=${rowsAt("Shared").length}`)
  }

  // ── D4 surfacing honesty ───────────────────────────────────────────────────
  console.log("\nD4 surfacing honesty")
  {
    // `OnlyHere` is declared in src/app.ts only; point the note at src/other.ts.
    const wrong = await call({ symbol: "OnlyHere", body: "wrong file", path: "src/other.ts" })
    check("name not declared in the given file => editor:false", wrong.json?.surfacing?.editor === false, JSON.stringify(wrong.json?.surfacing ?? {}).slice(0, 300))
    check("fileMatched false is declared", wrong.json?.surfacing?.fileMatched === false, String(wrong.json?.surfacing?.fileMatched))
    check("the reason names the file", String(wrong.json?.surfacing?.statement).includes("src/other.ts"), String(wrong.json?.surfacing?.statement))
    const absent = await call({ symbol: "NoSuchSymbolAnywhere", body: "absent" })
    check("absent name => editor:false", absent.json?.surfacing?.editor === false, String(absent.json?.surfacing?.editor))
    check("absent name reason says NO EDITOR SURFACE", String(absent.json?.surfacing?.statement).toUpperCase().includes("NO EDITOR SURFACE"), String(absent.json?.surfacing?.statement))
    const right = await call({ symbol: "OnlyHere", body: "right file", path: "src/app.ts" })
    check("name declared in the given file => editor:true", right.json?.surfacing?.editor === true, JSON.stringify(right.json?.surfacing ?? {}).slice(0, 300))
  }

  // ── D5 provenance ──────────────────────────────────────────────────────────
  console.log("\nD5 provenance")
  {
    // The handler is not the validation layer: the MCP/CLI door applies
    // validateToolArguments() before the handler runs, and THAT is what refuses an
    // option the schema does not declare. Test the contract where it is enforced.
    for (const key of ["authorClass", "author_class", "author"]) {
      let refused = false
      let msg = ""
      try { validateToolArguments(descriptor, { symbol: "computeTotal", body: "forged", [key]: "human" }) }
      catch (e: any) { refused = true; msg = String(e?.message ?? e) }
      check(`forged ${key} refused at the validation layer`, refused, `accepted: ${JSON.stringify({ symbol: "computeTotal", body: "forged", [key]: "human" })}`)
      if (refused) check(`forged ${key} refusal names the accepted options`, msg.includes("accepted options"), msg)
    }
    const ok = await call({ symbol: "computeTotal", body: "agent note" })
    check("tool writes author_class=agent", ok.json?.annotation?.author_class === "agent", String(ok.json?.annotation?.author_class))
  }

  // ── D6 control-character symmetry (ANNT-006) ───────────────────────────────
  // The rule "a label is a name, not a document" was applied to ONE of the three
  // caller-supplied strings: toolIdentity refused a control character while `symbol`
  // and `path` stored it verbatim. The consequence is bounded (the reply is honest and
  // the renderer escapes), but an inconsistency between three strings under one rule
  // is a defect in the contract, not a style preference.
  console.log("\nD6 control-character symmetry")
  {
    const CTRL = "a\u0000b"
    const NL = "a\nb"

    // Positive control: the already-guarded field must still refuse, so this block
    // cannot pass by the guard being disabled everywhere.
    for (const [label, value] of [["NUL", CTRL], ["newline", NL]] as const) {
      const r = await call({ symbol: "computeTotal", body: "x", toolIdentity: value })
      check(`toolIdentity refuses a ${label}`, r.isError === true, r.text.slice(0, 160))
    }

    // The symmetry: symbol and path must refuse the SAME characters under the SAME rule.
    for (const [label, value] of [["NUL", CTRL], ["newline", NL]] as const) {
      const rs = await call({ symbol: value, body: "x" })
      check(`symbol refuses a ${label}`, rs.isError === true, rs.text.slice(0, 160))
      const rp = await call({ symbol: "computeTotal", body: "x", path: value })
      check(`path refuses a ${label}`, rp.isError === true, rp.text.slice(0, 160))
    }

    // Nothing may have been stored by any of the refusals above.
    const strays = raw
      .prepare("SELECT COUNT(*) AS n FROM brain_annotation WHERE project_id=? AND (symbol_name LIKE '%' || char(10) || '%' OR COALESCE(symbol_path,'') LIKE '%' || char(10) || '%')")
      .get(projectId) as any
    check("no control character reached the store", (strays?.n ?? -1) === 0, `stored rows with a control char: ${strays?.n}`)

    // Negative controls: ordinary names still work, so the guard is a refusal of a
    // character class and not a disable of the tool.
    const plain = await call({ symbol: "computeTotal", body: "still works", path: "src/core.ts" })
    check("an ordinary symbol+path still stores", plain.isError !== true, plain.text.slice(0, 160))
    // A TAB inside a body is legitimate prose formatting and must NOT be refused —
    // body is a document, unlike the three name fields.
    const tabBody = await call({ symbol: "computeTotal", body: "line one\ttabbed" })
    check("a body may contain a TAB (a document, not a name)", tabBody.isError !== true, tabBody.text.slice(0, 160))
  }

  console.log(`\nDEEP: ${passed} passed, ${failed.length} failed`)
  if (failed.length) { for (const f of failed) console.log(`  - ${f}`); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(2) })
