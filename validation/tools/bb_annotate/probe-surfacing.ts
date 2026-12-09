// Surfacing measurement probe for bb_annotate (ANNT-002).
//
// THE PROPERTY: `surfacing.editor` is a MEASUREMENT, not a promise. It must equal the
// JOINT predicate every actual surface uses. The handler's statement says a note renders
// "in the editor hover section AND graph badge". Those are TWO surfaces with DIFFERENT
// predicates, so a single boolean cannot be true for both unless both agree.
//
// Method: write notes under (a) a simple name, (b) a qualified name, (c) a name+path,
// then ask the REAL consumers whether each note surfaces:
//   - hover:      src/lsp/hover.ts  (matches symbol_name = symbol.name OR qualified_name)
//   - graph:      visualization-engine annotationOverlay (matches symbol_name = node.name)
// A note the tool calls `editor: true` while the graph overlay drops it is a false claim.
import { getProjectId } from "../../../src/util/project-id"
import { BrainDatabase } from "../../../src/brain/database"

const FIXTURE = "validation/tools/bb_annotate/fixtures/multi"

let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail: string): void {
  if (ok) { passed++; console.log(`  PASS ${name}`) }
  else { failed++; failures.push(`${name}: ${detail}`); console.log(`  FAIL ${name} — ${detail}`) }
}

async function main(): Promise<void> {
  const projectId = getProjectId(FIXTURE)
  const raw = await BrainDatabase.getRawInstance(projectId as any)
  const { handler } = await import("../../../src/mcp/tools/bb_annotate/handler")
  const { visualizeProject } = await import("../../../src/intelligence/visualization/visualization-engine")

  const call = async (args: any) => {
    const res: any = await handler(args, { projectId })
    return { isError: res?.isError === true, text: String(res?.content?.[0]?.text ?? ""), json: (() => { try { return JSON.parse(String(res?.content?.[0]?.text ?? "")) } catch { return null } })() }
  }

  // The REAL graph overlay predicate, lifted verbatim in behaviour: match symbol_name to
  // node.name. We ask the engine itself rather than reimplement it.
  const graphNotesFor = async (symbolName: string) => {
    const res: any = await visualizeProject(projectId, { scope: "project", format: "json", maxNodes: 400, maxLinks: 4000 } as any)
    const ov = res?.considered?.overlays?.annotations
    if (!ov) return { present: false as const }
    const hit = (ov.items ?? []).some((it: any) => it.name === symbolName)
    return { present: true as const, notes: ov.notes, notesOnOtherPaths: ov.notesOnOtherPaths, hit }
  }

  // The REAL hover predicate: the SQL hover.ts issues.
  const hoverSees = (symbolName: string, qualifiedName: string, relativePath: string, absPath: string) => {
    const rows = raw.prepare(
      "SELECT symbol_name, symbol_path, body FROM brain_annotation WHERE project_id = (SELECT project_id FROM brain_file WHERE relative_path = ?) AND (symbol_name = ? OR symbol_name = ?) AND (symbol_path IS NULL OR symbol_path = ? OR symbol_path = ?) ORDER BY time_updated DESC, id",
    ).all(relativePath, symbolName, qualifiedName, relativePath, absPath) as any[]
    return rows.map((r) => `${r.symbol_name}@[${r.symbol_path ?? "NULL"}]`)
  }

  // ── case 1: simple name, no path ─────────────────────────────────────────────
  console.log("\n[case 1: simple name, no path — the documented happy path]")
  {
    const r = await call({ symbol: "computeTotal", body: "note on simple name" })
    check("exact name declared editor:true", r.json?.surfacing?.editor === true, `editor=${r.json?.surfacing?.editor}`)
    check("statement says it renders (hover+graph)", String(r.json?.surfacing?.statement).includes("renders"), r.json?.surfacing?.statement)
    const seen = hoverSees("computeTotal", "lib.Thing.computeTotal", "lib/Thing.java", "/abs/lib/Thing.java")
    check("hover predicate DOES show it", seen.length > 0, `hover rows=${JSON.stringify(seen)}`)
  }

  // ── case 2: qualified name — hover accepts it, graph overlay does not ───────
  console.log("\n[case 2: qualified name — hover accepts, graph badge matches node.name only]")
  {
    const r = await call({ symbol: "AccountService.handleRequest", body: "note on qualified name" })
    const editor = r.json?.surfacing?.editor
    check("qualified name declared editor:true", editor === true, `editor=${editor} statement=${r.json?.surfacing?.statement}`)
    const seen = hoverSees("handleRequest", "AccountService.handleRequest", "src/app.ts", "/abs/src/app.ts")
    check("hover predicate DOES show it (qualified_name arm)", seen.length > 0, `hover rows=${JSON.stringify(seen)}`)
    const g = await graphNotesFor("AccountService.handleRequest")
    console.log(`    graph overlay: notes=${g.present ? g.notes : "n/a"} onOtherPaths=${g.present ? g.notesOnOtherPaths : "n/a"} hit=${g.present ? g.hit : "n/a"}`)
    check(
      "DECISIVE: editor:true must also mean the graph badge shows it",
      !g.present || g.hit === true,
      `tool said editor:true and the statement named the graph badge, but the graph overlay did not attach it (hit=${g.present ? g.hit : "n/a"}, notesOnOtherPaths=${g.present ? g.notesOnOtherPaths : "n/a"})`,
    )
  }

  // ── case 3: name exists only in another file than the path ─────────────────
  console.log("\n[case 3: name + path where the path does NOT declare the name]")
  {
    // `OnlyHere` is declared in src/app.ts only. Point at src/other.ts.
    const r = await call({ symbol: "OnlyHere", body: "wrong file", path: "src/other.ts" })
    check("editor:false when the path does not declare the name", r.json?.surfacing?.editor === false, `editor=${r.json?.surfacing?.editor}`)
    check("fileMatched reported false", r.json?.surfacing?.fileMatched === false, `fileMatched=${r.json?.surfacing?.fileMatched}`)
    check("reason names the file", String(r.json?.surfacing?.statement).includes("src/other.ts"), r.json?.surfacing?.statement)
  }

  // ── case 4: a name nowhere in the index ────────────────────────────────────
  console.log("\n[case 4: a name the index does not publish]")
  {
    const r = await call({ symbol: "TotallyAbsentSymbol", body: "nowhere" })
    check("editor:false for an unknown name", r.json?.surfacing?.editor === false, `editor=${r.json?.surfacing?.editor}`)
    check("nameMatched false declared", r.json?.surfacing?.nameMatched === false, `nameMatched=${r.json?.surfacing?.nameMatched}`)
    check("statement says NO surface will show it", String(r.json?.surfacing?.statement).toUpperCase().includes("NO EDITOR SURFACE"), r.json?.surfacing?.statement)
  }

  console.log(`\nSURFACING: ${passed} passed, ${failed} failed`)
  if (failed) { for (const f of failures) console.log(`  - ${f}`); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(2) })
