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
import { hover } from "../../../src/lsp/hover"
import { handleGraphRequest, GRAPH_SCHEMA_VERSION } from "../../../src/lsp/graph_request"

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

  const call = async (args: any) => {
    const res: any = await handler(args, { projectId })
    return { isError: res?.isError === true, text: String(res?.content?.[0]?.text ?? ""), json: (() => { try { return JSON.parse(String(res?.content?.[0]?.text ?? "")) } catch { return null } })() }
  }

  // The REAL surfaces the statement names: the editor HOVER and the per-symbol GRAPH BADGE
  // (`graph_request.ts`). NOT the bb_visualize project overlay: that is a third surface with a
  // name-only predicate which DECLARES what it leaves out (`notesOnOtherPaths`), so it is not
  // the "graph badge" this tool's statement is about.
  const hoverSeesNote = async (relativePath: string, symbolName: string, body: string) => {
    const file = raw.prepare("SELECT id, path FROM brain_file WHERE project_id=? AND relative_path=?").get(projectId, relativePath) as any
    if (!file) return { ok: false, why: `no indexed file ${relativePath}` }
    const sym = raw.prepare("SELECT id, line_start FROM brain_symbol WHERE project_id=? AND name=? AND file_id=?").get(projectId, symbolName, file.id) as any
    if (!sym) return { ok: false, why: `${symbolName} not indexed in ${relativePath}` }
    const h: any = await hover(raw, { filePath: file.path, position: { line: sym.line_start - 1, character: 2 } } as any)
    return { ok: String(h?.data?.annotationSection ?? "").includes(body), why: "hover section" }
  }
  const graphBadgeSeesNote = async (relativePath: string, symbolName: string, body: string) => {
    const file = raw.prepare("SELECT id, path FROM brain_file WHERE project_id=? AND relative_path=?").get(projectId, relativePath) as any
    if (!file) return { ok: false, why: `no indexed file ${relativePath}` }
    const g: any = await handleGraphRequest(raw, projectId, { schemaVersion: GRAPH_SCHEMA_VERSION, symbol: symbolName, file: file.path, mode: "graph" } as any)
    return { ok: JSON.stringify(g?.annotations ?? []).includes(body), why: "graph badge annotations" }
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
    const hv = await hoverSeesNote("lib/Thing.java", "computeTotal", "note on simple name")
    check("editor:true => the HOVER shows it", hv.ok, hv.why)
    const gb = await graphBadgeSeesNote("lib/Thing.java", "computeTotal", "note on simple name")
    check("editor:true => the GRAPH BADGE shows it", gb.ok, gb.why)
  }

  // ── case 2: qualified name — hover accepts it, graph overlay does not ───────
  console.log("\n[case 2: qualified name — hover accepts, graph badge matches node.name only]")
  {
    const r = await call({ symbol: "AccountService.handleRequest", body: "note on qualified name" })
    const editor = r.json?.surfacing?.editor
    check("qualified name declared editor:true", editor === true, `editor=${editor} statement=${r.json?.surfacing?.statement}`)
    const hv = await hoverSeesNote("src/app.ts", "handleRequest", "note on qualified name")
    check("editor:true => the HOVER shows a qualified-name note", hv.ok, hv.why)
    const gb = await graphBadgeSeesNote("src/app.ts", "handleRequest", "note on qualified name")
    check("editor:true => the GRAPH BADGE shows a qualified-name note", gb.ok, gb.why)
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
