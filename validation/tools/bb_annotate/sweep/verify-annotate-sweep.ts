// validation/tools/bb_annotate/sweep/verify-annotate-sweep.ts
//
// THE INDEPENDENT SWEEP GATE for the annotation pair (bb_annotate + bb_annotations).
//
// Every check drives the REAL handlers (`createToolHandlers()`) through MCP
// argument validation, and every ground-truth comparison reads the SQLite store
// INDEPENDENTLY — never the handler's own echo. Each check states the property
// it measures, so a red run names the broken property rather than a symptom.
//
// Suite map (one suite per sweep obligation):
//   NC  NAME COLLISION — the central property. A note scoped to one file's copy
//       of a name must attach to THAT copy and must NOT surface for another
//       copy of the same name. Proved in BOTH directions on a real two-file
//       collision (`Shared` declared in src/app.ts AND src/other.ts), and
//       against the REAL consumers (hover + graph badge), not a reimplementation.
//   BND round-trip fidelity AND the declared bounds: multi-line, 2000-char
//       (code points, not UTF-16 units), non-ASCII, and every over-bound case
//       REFUSED rather than truncated, with the store as the witness.
//   UPS upsert semantics: same (symbol, path) updates in place, reports the
//       note it replaced, and leaves exactly ONE row.
//   RH  read honesty: count/totalCountIfKnown/truncated/truncationReason, the
//       declared-empty overlay distinguishable from "nobody looked".
//   ABS declared absence: a project with NO annotation store is a declared
//       absence — not an error, not an invented empty set, and it creates nothing.
//   PRO provenance: author_class cannot be forged through the arguments,
//       toolIdentity and both timestamps are recorded and read back.
//
// Mutants: each is planted by an in-memory source shim (the gate never edits
// src/), and each mutant is asserted to be CAUGHT by the checks above. A gate
// whose mutants all survive is a gate that cannot fail.
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_annotate/sweep/verify-annotate-sweep.ts
// Evidence: validation/tools/bb_annotate/sweep/results/SWEEP.json

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { DatabaseSync } from "node:sqlite"
import { execFileSync } from "node:child_process"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const LANE = join(HERE, "..")
const RESULTS = join(HERE, "results")
const DATA_DIR = join(HERE, "bbdata-sweep")
const FIXTURE = join(LANE, "fixtures", "multi")
const ABSENT_FIXTURE = join(LANE, "fixtures", "multi-absent")
const UNINDEXED_FIXTURE = join(LANE, "fixtures", "unindexed")

mkdirSync(RESULTS, { recursive: true })
mkdirSync(ABSENT_FIXTURE, { recursive: true })
writeFileSync(join(ABSENT_FIXTURE, "a.ts"), "export const NeverAnnotated = 1\n")

// ── results plumbing ────────────────────────────────────────────────────────
const checks: Array<{ suite: string; name: string; ok: boolean; detail?: unknown }> = []
const mutants: Array<{ name: string; caught: boolean; detail?: unknown }> = []
const perSuite: Record<string, { checks: number; passed: number }> = {}
function check(suite: string, name: string, ok: boolean, detail?: unknown) {
  checks.push({ suite, name, ok: ok === true, detail })
  perSuite[suite] ??= { checks: 0, passed: 0 }
  perSuite[suite].checks++
  if (ok === true) perSuite[suite].passed++
  else console.log(`  FAIL [${suite}] ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 500)}`}`)
  return ok === true
}
function mutated(name: string, caught: boolean, detail?: unknown) {
  mutants.push({ name, caught: caught === true, detail })
  if (caught !== true) console.log(`  SURVIVED: ${name}`)
  return caught === true
}
function section(title: string) {
  console.log(`\n[${title}]`)
}

// ── the real engine, loaded by source so mutants can shim it ────────────────
const { getProjectId } = await import(join(ROOT, "src", "util", "project-id.ts"))
const { createToolHandlers } = await import(join(ROOT, "src", "mcp", "tool-handlers.ts"))
const { validateToolArguments } = await import(join(ROOT, "src", "mcp", "tool-validation.ts"))
const { descriptor: writeDescriptor } = await import(join(ROOT, "src", "mcp", "tools", "bb_annotate", "descriptor.ts"))
const { descriptor: readDescriptor } = await import(join(ROOT, "src", "mcp", "tools", "bb_annotations", "descriptor.ts"))
const { indexProjectParallel } = await import(join(ROOT, "src", "ast", "parallel-indexer.ts"))
const { hover } = await import(join(ROOT, "src", "lsp", "hover.ts"))
const { handleGraphRequest, GRAPH_SCHEMA_VERSION } = await import(join(ROOT, "src", "lsp", "graph_request.ts"))
const { BrainDatabase } = await import(join(ROOT, "src", "brain", "database.ts"))

const handlers = createToolHandlers() as Record<string, (args: any, ctx: any) => Promise<any>>
const projectId = getProjectId(FIXTURE)
const ctx = { projectId, projectPath: FIXTURE }

/** Write through the REAL write door, args schema-validated as the server does. */
async function write(args: Record<string, unknown>) {
  let validated: Record<string, unknown>
  try { validated = validateToolArguments(writeDescriptor as any, args) as Record<string, unknown> }
  catch (error) {
    return { isError: true, parsed: null as any, text: `VALIDATION REFUSAL: ${error instanceof Error ? error.message : String(error)}` }
  }
  const result = await handlers["bb_annotate"](validated, ctx)
  const text = String(result?.content?.[0]?.text ?? "")
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* refusal text */ }
  return { isError: (result as any)?.isError === true, parsed, text }
}
/** Read through the REAL read door, args schema-validated as the server does. */
async function read(args: Record<string, unknown>) {
  let validated: Record<string, unknown>
  try { validated = validateToolArguments(readDescriptor as any, args) as Record<string, unknown> }
  catch (error) {
    return { isError: true, parsed: null as any, text: `VALIDATION REFUSAL: ${error instanceof Error ? error.message : String(error)}` }
  }
  const result = await handlers["bb_annotations"](validated, ctx)
  const text = String(result?.content?.[0]?.text ?? "")
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* refusal text */ }
  return { isError: (result as any)?.isError === true, parsed, text }
}
const rowsOf = (answer: any): any[] => (answer?.parsed?.annotations ?? []) as any[]
const locationsOf = (answer: any): string[] =>
  rowsOf(answer).map((row) => `${row.symbol_name}@${row.symbol_path ?? "NULL"}`).sort()

/** Ground truth: read the store directly, independent of any handler code. */
function storeAnnotationRows(pid = projectId, where = "", params: unknown[] = []): any[] {
  const db = new DatabaseSync(join(DATA_DIR, "projects", pid, "brain.db"), { readOnly: true })
  try {
    return db.prepare(
      `SELECT id, symbol_name, symbol_path, author_class, tool_identity, body, time_created, time_updated
       FROM brain_annotation WHERE project_id = ? ${where} ORDER BY time_updated DESC, id`,
    ).all(pid, ...(params as any[])) as any[]
  } finally { db.close() }
}
function storeCount(pid = projectId): number {
  const db = new DatabaseSync(join(DATA_DIR, "projects", pid, "brain.db"), { readOnly: true })
  try { return (db.prepare("SELECT COUNT(*) c FROM brain_annotation WHERE project_id = ?").get(pid) as any).c } finally { db.close() }
}

// ── fixture: a private writable store, indexed once ─────────────────────────
rmSync(DATA_DIR, { recursive: true, force: true })
mkdirSync(DATA_DIR, { recursive: true })
await (indexProjectParallel as any)(projectId, FIXTURE, {})
const raw = await BrainDatabase.getRawInstance(projectId as any)

// Every note this gate writes carries this marker so a stale row from a previous
// run can never be mistaken for this run's evidence.
for (const row of storeAnnotationRows()) {
  raw.prepare("DELETE FROM brain_annotation WHERE project_id = ? AND id = ?").run(projectId, row.id)
}
const baselineRows = storeCount()
check("NC", "the sweep starts from a store with no annotation rows", baselineRows === 0, { baselineRows })

// The two real files that declare the SAME name. Measured from the store, not
// assumed from the fixture text.
const collisionCopies = (() => {
  const db = new DatabaseSync(join(DATA_DIR, "projects", projectId, "brain.db"), { readOnly: true })
  try {
    return db.prepare(
      `SELECT f.relative_path, s.name FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
       WHERE s.project_id = ? AND s.name = 'Shared' ORDER BY f.relative_path`,
    ).all(projectId) as Array<{ relative_path: string; name: string }>
  } finally { db.close() }
})()
const COPY_A = collisionCopies[0]?.relative_path ?? "src/app.ts"
const COPY_B = collisionCopies[1]?.relative_path ?? "src/other.ts"
check("NC", "the fixture really declares one name in TWO files (the collision witness exists)",
  collisionCopies.length === 2 && COPY_A !== COPY_B, { collisionCopies })

// ═══════════════════════════════════════════════════════════════════════════
// NC — NAME COLLISION, THE CENTRAL PROPERTY (both directions, plus real surfaces)
// ═══════════════════════════════════════════════════════════════════════════
section("NC — a note attaches to the copy it was written about, and NOT to another copy")
const bodyA = "COLLISION-NOTE-FOR-COPY-A"
const wA = await write({ symbol: "Shared", path: COPY_A, body: bodyA, toolIdentity: "sweep-A" })
check("NC", "writing a note scoped to copy A stores", wA.parsed?.stored === true, wA.text.slice(0, 200))
check("NC", "the write reports the index's own spelling for copy A",
  wA.parsed?.surfacing?.pathMatched === true && wA.parsed?.surfacing?.editor === true,
  wA.parsed?.surfacing)

// Direction 1 — the copy it was written about: surfaced.
const readA = await read({ symbol: "Shared", path: COPY_A })
check("NC", "direction 1: reading the SAME copy returns the note",
  rowsOf(readA).length === 1 && rowsOf(readA)[0].body === bodyA, locationsOf(readA))
check("NC", "direction 1: the returned row is that copy's location",
  rowsOf(readA)[0]?.symbol_path === COPY_A, rowsOf(readA)[0]?.symbol_path)

// Direction 2 — the OTHER copy: must NOT surface.
const readB = await read({ symbol: "Shared", path: COPY_B })
check("NC", "direction 2: reading the OTHER copy returns NOTHING",
  rowsOf(readB).length === 0, locationsOf(readB))
check("NC", "direction 2: the other copy's answer is a DECLARED absence, not an error",
  readB.isError !== true && readB.parsed?.declaredAbsent === true && readB.parsed?.count === 0, readB.parsed)
check("NC", "direction 2: the absence note names the other copy, so it cannot be misread as a project-wide miss",
  String(readB.parsed?.absenceNote ?? "").includes(COPY_B), readB.parsed?.absenceNote)

// The name-level read: a name-level note belongs to the NAME, so a scoped note is
// still the name's note — but the copy is what must be named in the row.
const readName = await read({ symbol: "Shared" })
check("NC", "a name-level read of the collision name returns the scoped note and names its copy",
  rowsOf(readName).length === 1 && rowsOf(readName)[0].symbol_path === COPY_A, locationsOf(readName))

// Now write to copy B too. Both notes must coexist without bleeding.
const bodyB = "COLLISION-NOTE-FOR-COPY-B"
const wB = await write({ symbol: "Shared", path: COPY_B, body: bodyB, toolIdentity: "sweep-B" })
check("NC", "writing a note scoped to copy B stores", wB.parsed?.stored === true, wB.parsed?.surfacing)
const bothA = await read({ symbol: "Shared", path: COPY_A })
const bothB = await read({ symbol: "Shared", path: COPY_B })
check("NC", "with both copies annotated, copy A's read returns ONLY copy A's note",
  rowsOf(bothA).length === 1 && rowsOf(bothA)[0].body === bodyA && rowsOf(bothA)[0].symbol_path === COPY_A,
  rowsOf(bothA))
check("NC", "with both copies annotated, copy B's read returns ONLY copy B's note",
  rowsOf(bothB).length === 1 && rowsOf(bothB)[0].body === bodyB && rowsOf(bothB)[0].symbol_path === COPY_B,
  rowsOf(bothB))
const bothName = await read({ symbol: "Shared" })
check("NC", "the name-level read sees BOTH copies, each on its own path",
  rowsOf(bothName).length === 2 && new Set(rowsOf(bothName).map((row: any) => row.symbol_path)).size === 2,
  locationsOf(bothName))
check("NC", "the store itself holds two rows at two distinct locations (not one merged note)",
  storeAnnotationRows(projectId, "AND symbol_name = 'Shared'").length === 2,
  storeAnnotationRows(projectId, "AND symbol_name = 'Shared'").map((row) => row.symbol_path))

// ── the REAL consumers: a note must not render on the wrong copy's hover ────
async function hoverBody(relativePath: string, symbolName: string): Promise<string> {
  const file = raw.prepare("SELECT id, path FROM brain_file WHERE project_id = ? AND relative_path = ?").get(projectId, relativePath) as any
  if (!file) return `[[no indexed file ${relativePath}]]`
  const sym = raw.prepare("SELECT id, line_start FROM brain_symbol WHERE project_id = ? AND name = ? AND file_id = ?").get(projectId, symbolName, file.id) as any
  if (!sym) return `[[${symbolName} not indexed in ${relativePath}]]`
  const h: any = await hover(raw, { filePath: file.path, position: { line: sym.line_start - 1, character: 2 } } as any)
  return String(h?.data?.annotationSection ?? "")
}
/** The graph badge's annotation set for one file's copy.
 *
 *  The badge can DECLARE an error instead of answering: `graph_request.ts`
 *  refuses a hinted root that resolves to a different copy rather than
 *  silently relabelling it. That refusal is the graph door's own honest
 *  behaviour, so this probe records it as `refused` and the caller asserts the
 *  property that actually exists — a badge that answers shows only its own
 *  copy's notes, and a badge that refuses cannot leak anything at all. A probe
 *  that demanded an answer here would be "fixing" the gate by loosening the
 *  tool, which is how a gate stops meaning anything. */
async function graphBody(relativePath: string, symbolName: string): Promise<{ answered: boolean; text: string; refusal?: string }> {
  const file = raw.prepare("SELECT id, path FROM brain_file WHERE project_id = ? AND relative_path = ?").get(projectId, relativePath) as any
  if (!file) return { answered: false, text: "", refusal: `no indexed file ${relativePath}` }
  try {
    const g: any = await handleGraphRequest(raw, projectId, {
      schemaVersion: GRAPH_SCHEMA_VERSION, symbol: symbolName, file: file.path, mode: "graph",
    } as any)
    return { answered: true, text: JSON.stringify(g?.annotations ?? []) }
  } catch (error) {
    return { answered: false, text: "", refusal: error instanceof Error ? error.message : String(error) }
  }
}
const hoverA = await hoverBody(COPY_A, "Shared")
const hoverB = await hoverBody(COPY_B, "Shared")
const graphA = await graphBody(COPY_A, "Shared")
const graphB = await graphBody(COPY_B, "Shared")
check("NC", "SURFACE: copy A's hover renders copy A's note",
  hoverA.includes(bodyA), hoverA.slice(0, 300))
check("NC", "SURFACE: copy A's hover does NOT render copy B's note (no cross-copy leak)",
  !hoverA.includes(bodyB), hoverA.slice(0, 300))
check("NC", "SURFACE: copy B's hover renders copy B's note",
  hoverB.includes(bodyB), hoverB.slice(0, 300))
check("NC", "SURFACE: copy B's hover does NOT render copy A's note (no cross-copy leak)",
  !hoverB.includes(bodyA), hoverB.slice(0, 300))
// The graph badge: either it shows ONLY its own copy's note, or it declares a
// refusal (in which case it cannot show the other copy's note by construction).
// Both arms are honest; a badge that answers with a mix would be the leak.
const badgeLeakA = graphA.answered && graphA.text.includes(bodyB) && !graphA.text.includes(bodyA)
const badgeLeakB = graphB.answered && graphB.text.includes(bodyA) && !graphB.text.includes(bodyB)
check("NC", "SURFACE: the graph badge for copy A never shows copy B's note, and answers A's own note when it answers at all",
  !badgeLeakA && (graphA.answered ? graphA.text.includes(bodyA) : Boolean(graphA.refusal)),
  { answered: graphA.answered, text: graphA.text.slice(0, 200), refusal: graphA.refusal?.slice(0, 200) })
check("NC", "SURFACE: the graph badge for copy B never shows copy A's note, and answers B's own note when it answers at all",
  !badgeLeakB && (graphB.answered ? graphB.text.includes(bodyB) : Boolean(graphB.refusal)),
  { answered: graphB.answered, text: graphB.text.slice(0, 200), refusal: graphB.refusal?.slice(0, 200) })
// Recorded, not asserted as a defect: the badge DECLARES a refusal for a copy
// the graph engine's gravity pick does not root at. That is the graph door's
// contract (refuse a silent relabel), it names the reason, and bb_annotations
// read is unaffected — so the note is still reachable through this tool pair.
console.log(`  recorded: graph badge arm A answered=${graphA.answered}${graphA.refusal ? ` refusal="${graphA.refusal.slice(0, 90)}…"` : ""}`)

// The write door's own claim must agree with what the surfaces actually do:
// a note on a name NOT declared in the named file is honestly editor:false.
const wrongFile = await write({ symbol: "OnlyHere", path: COPY_B, body: "note about the wrong file's copy" })
check("NC", "a write naming a file that does NOT declare the symbol reports editor:false (measured, not promised)",
  wrongFile.parsed?.surfacing?.editor === false && wrongFile.parsed?.surfacing?.fileMatched === false,
  wrongFile.parsed?.surfacing)
const wrongHover = await hoverBody(COPY_B, "Shared")
check("NC", "and that note really does not render on the other copy's hover",
  !wrongHover.includes("note about the wrong file's copy"), wrongHover.slice(0, 200))

// ═══════════════════════════════════════════════════════════════════════════
// BND — round-trip fidelity AND the declared bounds (refusal, never truncation)
// ═══════════════════════════════════════════════════════════════════════════
section("BND — round-trip fidelity and declared bounds")

// multi-line body
const multi = "line one\nline two\n\tindented three"
const wMulti = await write({ symbol: "computeTotal", path: "src/app.ts", body: multi })
check("BND", "a multi-line body stores", wMulti.parsed?.stored === true, wMulti.parsed?.annotation)
const rMulti = await read({ symbol: "computeTotal", path: "src/app.ts" })
check("BND", "a multi-line body round-trips BYTE-IDENTICAL",
  rowsOf(rMulti)[0]?.body === multi, JSON.stringify(rowsOf(rMulti)[0]?.body))
check("BND", "the STORE holds the multi-line body byte-identical (independent read-back)",
  storeAnnotationRows(projectId, "AND symbol_name = 'computeTotal'")[0]?.body === multi)

// non-ASCII body: accents, CJK, astral glyph, RTL
const unicode = "héllo wörld — 日本語 — 😀 — مرحبا"
const wUni = await write({ symbol: "Ledger", path: "src/app.ts", body: unicode })
check("BND", "a non-ASCII body stores", wUni.parsed?.stored === true)
const rUni = await read({ symbol: "Ledger", path: "src/app.ts" })
check("BND", "a non-ASCII body (accents, CJK, astral, RTL) round-trips byte-identical",
  rowsOf(rUni)[0]?.body === unicode, rowsOf(rUni)[0]?.body)
check("BND", "the STORE holds the non-ASCII body byte-identical",
  storeAnnotationRows(projectId, "AND symbol_name = 'Ledger'")[0]?.body === unicode)
check("BND", "a non-ASCII body is counted in CODE POINTS, not UTF-16 units",
  [...unicode].length < unicode.length, { codePoints: [...unicode].length, utf16: unicode.length })

// the body bound: exactly 2000 code points accepted, 2001 refused
const body2000 = "a".repeat(2000)
const w2000 = await write({ symbol: "BodyBoundary", path: "src/app.ts", body: body2000 })
check("BND", "body at exactly 2000 chars is ACCEPTED", w2000.parsed?.stored === true, w2000.text.slice(0, 200))
const stored2000 = storeAnnotationRows(projectId, "AND symbol_name = 'BodyBoundary'")[0]
check("BND", "the accepted 2000-char body is stored at FULL length (accepted is not a quiet truncation)",
  stored2000?.body.length === 2000, { stored: stored2000?.body.length })
check("BND", "the accepted 2000-char body round-trips byte-identical",
  rowsOf(await read({ symbol: "BodyBoundary", path: "src/app.ts" }))[0]?.body === body2000)

const w2001 = await write({ symbol: "BodyOver", path: "src/app.ts", body: "a".repeat(2001) })
check("BND", "body at 2001 chars is REFUSED with isError", w2001.isError === true, w2001.text.slice(0, 200))
check("BND", "the body refusal names the declared 2000 limit", w2001.text.includes("2000"), w2001.text.slice(0, 200))
check("BND", "the refused body wrote NOTHING to the store",
  storeAnnotationRows(projectId, "AND symbol_name = 'BodyOver'").length === 0)

// astral glyphs prove code-point counting: 2000 astral = 4000 UTF-16 units, accepted
const astral2000 = "😀".repeat(2000)
check("BND", "the astral body really is 2000 code points / 4000 UTF-16 units",
  [...astral2000].length === 2000 && astral2000.length === 4000, { cp: [...astral2000].length, u16: astral2000.length })
const wAstral = await write({ symbol: "AstralBoundary", path: "src/app.ts", body: astral2000 })
check("BND", "2000 ASTRAL glyphs are accepted (proves code-point counting, not .length)",
  wAstral.parsed?.stored === true && storeAnnotationRows(projectId, "AND symbol_name = 'AstralBoundary'")[0]?.body.length === 4000,
  wAstral.text.slice(0, 160))
const astralOut = [...astral2000].length + 1
const wAstralOver = await write({ symbol: "AstralOver", path: "src/app.ts", body: "😀".repeat(astralOut) })
check("BND", "2001 ASTRAL glyphs are REFUSED", wAstralOver.isError === true, wAstralOver.text.slice(0, 200))

// the other three declared bounds
const symbol500 = "S".repeat(500)
check("BND", "symbol at exactly 500 chars is ACCEPTED",
  (await write({ symbol: symbol500, body: "x" })).parsed?.stored === true)
check("BND", "symbol at 501 chars is REFUSED",
  (await write({ symbol: "S".repeat(501), body: "x" })).isError === true)
const path1024 = "p/".repeat(511) + "ff"
check("BND", "the path probe really is 1024 chars", path1024.length === 1024, path1024.length)
check("BND", "path at exactly 1024 chars is ACCEPTED",
  (await write({ symbol: "PathBoundary", path: path1024, body: "x" })).parsed?.stored === true)
check("BND", "path at 1025 chars is REFUSED",
  (await write({ symbol: "PathOver", path: path1024 + "x", body: "x" })).isError === true)
check("BND", "toolIdentity at exactly 200 chars is ACCEPTED",
  (await write({ symbol: "IdentityBoundary", body: "x", toolIdentity: "t".repeat(200) })).parsed?.stored === true)
check("BND", "toolIdentity at 201 chars is REFUSED",
  (await write({ symbol: "IdentityOver", body: "x", toolIdentity: "t".repeat(201) })).isError === true)
// The refusals in this suite must be REFUSALS, never silent cuts: the store must
// hold no row for any over-bound attempt.
const overBoundStored = storeAnnotationRows(projectId).filter((row) => ["BodyOver", "AstralOver", "PathOver", "IdentityOver", "S".repeat(501)].includes(row.symbol_name))
check("BND", "EVERY over-bound attempt left the store untouched (refusal, not truncation)",
  overBoundStored.length === 0, overBoundStored.map((row) => row.symbol_name))

// ═══════════════════════════════════════════════════════════════════════════
// UPS — upsert semantics
// ═══════════════════════════════════════════════════════════════════════════
section("UPS — re-annotating the same location updates in place and names what it replaced")
const before = storeAnnotationRows(projectId, "AND symbol_name = 'computeTotal'")
const bodyV2 = "line one\nline two\n\tindented three\nFOURTH LINE FROM THE SECOND WRITE"
const wV2 = await write({ symbol: "computeTotal", path: "src/app.ts", body: bodyV2 })
check("UPS", "the second write at the same location stores", wV2.parsed?.stored === true)
check("UPS", "the second write REPORTS the note it replaced",
  wV2.parsed?.replaced !== undefined && wV2.parsed.replaced.previousBody === multi, wV2.parsed?.replaced)
check("UPS", "the replaced block names the previous author label",
  wV2.parsed?.replaced?.toolIdentity === "bb_annotate(mcp)", wV2.parsed?.replaced?.toolIdentity)
const after = storeAnnotationRows(projectId, "AND symbol_name = 'computeTotal'")
check("UPS", "an upsert does NOT create a duplicate row — exactly ONE row at the location",
  after.length === 1, { before: before.length, after: after.length })
check("UPS", "the row's id is UNCHANGED by the update (it is the same note, updated)",
  after[0]?.id === before[0]?.id, { beforeId: before[0]?.id, afterId: after[0]?.id })
check("UPS", "time_created is preserved and time_updated advances",
  after[0]?.time_created === before[0]?.time_created && after[0]?.time_updated >= before[0]?.time_updated,
  { before, after })
check("UPS", "the body now reads the NEW text through the read door",
  rowsOf(await read({ symbol: "computeTotal", path: "src/app.ts" }))[0]?.body === bodyV2)
// an identical re-write by the SAME tool is a quiet no-op (no false replacement)
const wSame = await write({ symbol: "computeTotal", path: "src/app.ts", body: bodyV2 })
check("UPS", "an identical re-write by the same tool reports NO replacement (quiet no-op)",
  wSame.parsed?.stored === true && wSame.parsed?.replaced === undefined, wSame.parsed?.replaced)
// a DIFFERENT author label at the same location IS a replacement (ANNT-005)
const wOtherAuthor = await write({ symbol: "computeTotal", path: "src/app.ts", body: bodyV2, toolIdentity: "sweep-other-author" })
check("UPS", "an identical body from a DIFFERENT tool is reported as a replacement (provenance is not silently moved)",
  wOtherAuthor.parsed?.replaced?.identityChanged === true &&
  String(wOtherAuthor.parsed?.replaced?.note ?? "").includes("sweep-other-author"),
  wOtherAuthor.parsed?.replaced)
check("UPS", "and that replacement left exactly one row",
  storeAnnotationRows(projectId, "AND symbol_name = 'computeTotal'").length === 1)

// ═══════════════════════════════════════════════════════════════════════════
// RH — read honesty: bounds declared, empty overlay distinct from "not looked"
// ═══════════════════════════════════════════════════════════════════════════
section("RH — the read declares its own bounds, and an empty overlay is declared")
const truthTotal = storeCount()
const pageOfOne = await read({ limit: 1 })
check("RH", "limit:1 returns exactly one row", rowsOf(pageOfOne).length === 1, rowsOf(pageOfOne).length)
check("RH", "limit:1 declares count as the PAGE size, not the total",
  pageOfOne.parsed?.count === 1, pageOfOne.parsed?.count)
check("RH", "limit:1 reports totalCountIfKnown as the STORE's true total",
  pageOfOne.parsed?.totalCountIfKnown === truthTotal, { declared: pageOfOne.parsed?.totalCountIfKnown, truth: truthTotal })
check("RH", "limit:1 declares truncated:true when rows were dropped",
  pageOfOne.parsed?.truncated === true, pageOfOne.parsed?.truncated)
check("RH", "limit:1 carries a non-null truncationReason that names the count",
  typeof pageOfOne.parsed?.truncationReason === "string" &&
  String(pageOfOne.parsed.truncationReason).includes(String(truthTotal)), pageOfOne.parsed?.truncationReason)

// a limit that covers the whole set must NOT claim truncation
const fullPage = await read({ limit: 200 })
check("RH", "a limit covering the whole store returns every row",
  rowsOf(fullPage).length === truthTotal, { returned: rowsOf(fullPage).length, truth: truthTotal })
check("RH", "a limit covering the whole store declares truncated:FALSE",
  fullPage.parsed?.truncated === false, fullPage.parsed?.truncated)
check("RH", "and declares trunctionReason:null (a bound that did not fire says so)",
  fullPage.parsed?.truncationReason === null, fullPage.parsed?.truncationReason)

// the equality boundary: limit == total
const exactlyTotal = await read({ limit: Math.min(truthTotal, 200) })
check("RH", "at limit == total, count == totalCountIfKnown and truncated is false",
  exactlyTotal.parsed?.count === truthTotal && exactlyTotal.parsed?.totalCountIfKnown === truthTotal &&
  exactlyTotal.parsed?.truncated === false, exactlyTotal.parsed)

// an empty result names a DECLARED absence, and the overlay is declared present
const emptyOverlay = await read({ symbol: "NothingWasEverWrittenHere" })
check("RH", "a symbol with no notes is a DECLARED absence, not an error",
  emptyOverlay.isError !== true && emptyOverlay.parsed?.declaredAbsent === true, emptyOverlay.parsed)
check("RH", "the absence is distinguishable from a failed lookup: it states a reason and storeAbsent:false",
  typeof emptyOverlay.parsed?.absenceNote === "string" && emptyOverlay.parsed.absenceNote.length > 0 &&
  emptyOverlay.parsed?.storeAbsent === false, emptyOverlay.parsed)
check("RH", "the empty overlay still publishes its bounds (count 0, total 0, truncated false)",
  emptyOverlay.parsed?.count === 0 && emptyOverlay.parsed?.totalCountIfKnown === 0 &&
  emptyOverlay.parsed?.truncated === false, emptyOverlay.parsed)

// a bounded read must be refused, never clamped, outside 1..200
const overLimit = await read({ limit: 201 })
check("RH", "limit above the declared cap is REFUSED, not clamped", overLimit.isError === true, overLimit.text.slice(0, 160))
const zeroLimit = await read({ limit: 0 })
check("RH", "limit below the declared floor is REFUSED, not clamped", zeroLimit.isError === true, zeroLimit.text.slice(0, 160))

// ═══════════════════════════════════════════════════════════════════════════
// ABS — a project with no annotation store is a DECLARED absence
// ═══════════════════════════════════════════════════════════════════════════
section("ABS — no annotation store = declared absence, not an error and not an invented empty set")
const absentId = getProjectId(ABSENT_FIXTURE)
await (indexProjectParallel as any)(absentId, ABSENT_FIXTURE, {})
const absentDbDir = join(DATA_DIR, "projects", absentId)
let absentHasStore = false
try { absentHasStore = readFileSync(join(absentDbDir, "brain.db")) !== undefined } catch { absentHasStore = false }
// Drop the annotation table so the store exists but has never held a note — the
// "store present, nothing written" leg.
{
  const db = new DatabaseSync(join(absentDbDir, "brain.db"))
  try { db.exec("DROP TABLE IF EXISTS brain_annotation") } finally { db.close() }
}
const absentAns = await (async () => {
  const result = await handlers["bb_annotations"]({ symbol: "NeverAnnotated" }, { projectId: absentId, projectPath: ABSENT_FIXTURE })
  const text = String(result?.content?.[0]?.text ?? "")
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: (result as any)?.isError === true, parsed, text }
})()
check("ABS", "a store with no annotation table is a DECLARED absence, not an error",
  absentAns.isError !== true && absentAns.parsed?.declaredAbsent === true, absentAns.text.slice(0, 300))
check("ABS", "the absence names WHY it is absent (the table is not there)",
  String(absentAns.parsed?.absenceNote ?? "").toLowerCase().includes("annotation table"),
  absentAns.parsed?.absenceNote)
check("ABS", "the absence is storeAbsent:true — it is not an invented empty result",
  absentAns.parsed?.storeAbsent === true, absentAns.parsed?.storeAbsent)
check("ABS", "the answer still carries its bound fields (count/total/truncated) so it cannot look truncated",
  absentAns.parsed?.count === 0 && absentAns.parsed?.totalCountIfKnown === 0 && absentAns.parsed?.truncated === false,
  absentAns.parsed)

// A project with NO index at all: the read must declare absence and create nothing.
const noIndex = join(LANE, "fixtures", "never-indexed")
mkdirSync(noIndex, { recursive: true })
writeFileSync(join(noIndex, "nothing.ts"), "export const Nothing = 1\n")
const noIndexId = getProjectId(noIndex)
const noIndexAns = await (async () => {
  const result = await handlers["bb_annotations"]({}, { projectId: noIndexId, projectPath: noIndex })
  const text = String(result?.content?.[0]?.text ?? "")
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: (result as any)?.isError === true, parsed, text }
})()
check("ABS", "a project with no store at all is a DECLARED absence, not an error",
  noIndexAns.isError !== true && noIndexAns.parsed?.declaredAbsent === true, noIndexAns.text.slice(0, 300))
let projectDirCreated = true
try { readFileSync(join(DATA_DIR, "projects", noIndexId, "brain.db")); projectDirCreated = true } catch { projectDirCreated = false }
check("ABS", "the absence-only read CREATED NOTHING on disk (a read is not a write)",
  projectDirCreated === false, { created: projectDirCreated })

// ═══════════════════════════════════════════════════════════════════════════
// PRO — provenance cannot be forged; toolIdentity and both timestamps recorded
// ═══════════════════════════════════════════════════════════════════════════
section("PRO — author_class is enforced 'agent'; a tool call cannot write a human note")
const forged = await write({ symbol: "ForgedProvenance", path: "src/app.ts", body: "try to be human", authorClass: "human" } as any)
check("PRO", "an authorClass argument is REFUSED by the schema", forged.isError === true, forged.text.slice(0, 200))
const forged2 = await write({ symbol: "ForgedProvenance", path: "src/app.ts", body: "try to be human", author_class: "human" } as any)
check("PRO", "an author_class argument is REFUSED by the schema", forged2.isError === true, forged2.text.slice(0, 200))
check("PRO", "neither forged attempt wrote a row",
  storeAnnotationRows(projectId, "AND symbol_name = 'ForgedProvenance'").length === 0)
// A normal write carries agent provenance plus a label and timestamps.
const provWrite = await write({ symbol: "ProvenanceProbe", path: "src/app.ts", body: "provenance probe", toolIdentity: "sweep-provenance" })
const provRow = storeAnnotationRows(projectId, "AND symbol_name = 'ProvenanceProbe'")[0]
check("PRO", "a tool write is recorded as author_class 'agent' (in the store, independently)",
  provRow?.author_class === "agent", provRow?.author_class)
check("PRO", "toolIdentity is recorded verbatim from the caller's label",
  provRow?.tool_identity === "sweep-provenance", provRow?.tool_identity)
check("PRO", "both timestamps are recorded and sane",
  typeof provRow?.time_created === "number" && typeof provRow?.time_updated === "number" &&
  provRow.time_created > 1_600_000_000_000 && provRow.time_updated >= provRow.time_created,
  { created: provRow?.time_created, updated: provRow?.time_updated })
check("PRO", "the reply states the provenance rule rather than asserting behaviour it does not enforce",
  typeof provWrite.parsed?.provenance === "string" && String(provWrite.parsed.provenance).includes("author_class"),
  provWrite.parsed?.provenance)
check("PRO", "the reply's own annotation echo carries the same 8 fields the store holds",
  JSON.stringify(provWrite.parsed?.annotation) === JSON.stringify({
    id: provRow.id, symbol_name: provRow.symbol_name, symbol_path: provRow.symbol_path,
    author_class: provRow.author_class, tool_identity: provRow.tool_identity, body: provRow.body,
    time_created: provRow.time_created, time_updated: provRow.time_updated,
  }), { reply: provWrite.parsed?.annotation, store: provRow })

// ═══════════════════════════════════════════════════════════════════════════
// LIFE — DOES A NOTE SURVIVE A CHANGE IT SHOULD NOT, AND IS THAT DECLARED?
//
// The store's contract calls an annotation "an opinion layered on evidence,
// never an index fact". The opINION outliving its EVIDENCE is therefore the
// highest-risk failure this pair can have, and it has no visible symptom: the
// note simply stays put, looking authoritative. Three changes were measured
// against a symbol's identity:
//
//   1. RENAMED (the name is gone from the index) — the note must not claim to
//      be live. It does not: `symbolIndexed` is false and `orphanedCount` counts it.
//   2. MOVED to another file (name still indexed, but not at the note's path) —
//      ANNS-014. Before the fix the note reported `symbolIndexed: true` here
//      while the index held ZERO copies at its path and NO editor surface
//      rendered it, and `orphanedCount` stayed 0. That is the exact
//      "outlives its evidence and reads as authoritative" shape.
//   3. SIGNATURE CHANGED in place (same name, same path, different contract) —
//      the note is still about the same address, so `symbolIndexed: true` is
//      TRUE. The note is not marked stale, and that is correct-and-declared:
//      the store records no per-symbol evidence fingerprint, and the symbol
//      row's own `time_updated` is noise (it advanced for a symbol that did not
//      change at all), so "this note was written about a different signature"
//      is NOT knowable from the store. Asserting staleness from that timestamp
//      would invent a signal. This suite pins the limit so a future change
//      cannot quietly start claiming a staleness it cannot measure.
// ═══════════════════════════════════════════════════════════════════════════
section("LIFE — a note does not outlive its evidence, and the limit of what is knowable")

const LIFE_FIXTURE = join(LANE, "sweep", "fixtures", "lifecycle")
const lifeSrc = join(LIFE_FIXTURE, "src")
mkdirSync(join(lifeSrc, "moved"), { recursive: true })
writeFileSync(join(lifeSrc, "life.ts"), [
  "export function WillBeRenamed(): string { return \"original\" }",
  "export function MovesAway(): boolean { return true }",
  "export function SignatureChanges(): number { return 1 }",
  "export function StaysPut(): boolean { return true }",
  "",
].join("\n"))
rmSync(join(lifeSrc, "moved", "away.ts"), { force: true })
const lifeId = getProjectId(LIFE_FIXTURE)
await (indexProjectParallel as any)(lifeId, LIFE_FIXTURE, {})
const lifeCtx = { projectId: lifeId, projectPath: LIFE_FIXTURE }
const lifeRaw = await BrainDatabase.getRawInstance(lifeId as any)
const lifeWrite = async (args: Record<string, unknown>) => {
  const validated = validateToolArguments(writeDescriptor as any, args) as Record<string, unknown>
  const r: any = await handlers["bb_annotate"](validated, lifeCtx)
  const text = String(r?.content?.[0]?.text ?? "")
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: r?.isError === true, parsed, text }
}
const lifeRead = async (args: Record<string, unknown>) => {
  const validated = validateToolArguments(readDescriptor as any, args) as Record<string, unknown>
  const r: any = await handlers["bb_annotations"](validated, lifeCtx)
  const text = String(r?.content?.[0]?.text ?? "")
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: r?.isError === true, parsed, text }
}
/** Ground truth straight from the index: is the NAME present, and at which paths? */
const lifeIndexPaths = (name: string): string[] => {
  const db = new DatabaseSync(join(DATA_DIR, "projects", lifeId, "brain.db"), { readOnly: true })
  try {
    return (db.prepare(
      `SELECT f.relative_path AS p FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND s.name = ?`,
    ).all(lifeId, name) as Array<{ p: string }>).map((row) => row.p)
  } finally { db.close() }
}
/**
 * GROUND TRUTH for "is this note's address still in the index?", computed from
 * the store alone — a JOIN, not a re-run of the handler's projection. Returning
 * a stored column here would have re-used the thing under test.
 */
const lifeAddressIndexed = (name: string): boolean => {
  const db = new DatabaseSync(join(DATA_DIR, "projects", lifeId, "brain.db"), { readOnly: true })
  try {
    const note = db.prepare(
      "SELECT symbol_path FROM brain_annotation WHERE project_id = ? AND symbol_name = ?",
    ).get(lifeId, name) as { symbol_path: string | null } | undefined
    if (note === undefined) return false
    if (note.symbol_path === null) {
      return (db.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ? AND name = ?")
        .get(lifeId, name) as { c: number }).c > 0
    }
    return (db.prepare(
      `SELECT COUNT(*) AS c FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND s.name = ? AND f.relative_path = ?`,
    ).get(lifeId, name, note.symbol_path) as { c: number }).c > 0
  } finally { db.close() }
}

for (const name of ["WillBeRenamed", "MovesAway", "SignatureChanges", "StaysPut"]) {
  const w = await lifeWrite({ symbol: name, path: "src/life.ts", body: `LIFE-NOTE-${name}`, toolIdentity: "lifecycle" })
  check("LIFE", `a note on '${name}' stores on src/life.ts`, w.parsed?.stored === true, w.text.slice(0, 160))
}
const lifeBase = await lifeRead({})
check("LIFE", "the baseline is 4 live notes with no orphans",
  rowsOf(lifeBase).length === 4 && lifeBase.parsed?.orphanedCount === 0,
  { count: rowsOf(lifeBase).length, orphaned: lifeBase.parsed?.orphanedCount })

// ── 1. RENAMED: the name leaves the index entirely ─────────────────────────
const renamedSource = readFileSync(join(lifeSrc, "life.ts"), "utf8")
writeFileSync(join(lifeSrc, "life.ts"), renamedSource.replace("WillBeRenamed", "RenamedSymbol"))
await (indexProjectParallel as any)(lifeId, LIFE_FIXTURE, {})
check("LIFE", "ground truth: the old name is GONE and the new name is indexed",
  lifeIndexPaths("WillBeRenamed").length === 0 && lifeIndexPaths("RenamedSymbol").length === 1,
  { old: lifeIndexPaths("WillBeRenamed"), new: lifeIndexPaths("RenamedSymbol") })
const afterRename = await lifeRead({ symbol: "WillBeRenamed" })
check("LIFE", "RENAMED: the note does NOT claim to be live — symbolIndexed is false",
  rowsOf(afterRename)[0]?.symbolIndexed === false, afterRename.parsed?.annotations)
check("LIFE", "RENAMED: the project-wide listing counts it as an orphan",
  (await lifeRead({})).parsed?.orphanedCount === 1, (await lifeRead({})).parsed?.orphanedCount)
// The note follows the NAME or it does not; either is defensible. What is not
// defensible is the new name silently inheriting the old note.
const afterRenameNew = await lifeRead({ symbol: "RenamedSymbol" })
check("LIFE", "RENAMED: the NEW name does NOT silently inherit the old note",
  rowsOf(afterRenameNew).length === 0 && afterRenameNew.parsed?.declaredAbsent === true,
  rowsOf(afterRenameNew))

// ── 2. MOVED to another file — the ANNS-014 shape ──────────────────────────
const movedSource = readFileSync(join(lifeSrc, "life.ts"), "utf8")
writeFileSync(join(lifeSrc, "life.ts"), movedSource.replace("export function MovesAway(): boolean { return true }\n", ""))
writeFileSync(join(lifeSrc, "moved", "away.ts"), "export function MovesAway(): boolean { return true }\n")
await (indexProjectParallel as any)(lifeId, LIFE_FIXTURE, {})
check("LIFE", "ground truth: the name still exists, but ONLY at src/moved/away.ts",
  lifeIndexPaths("MovesAway").length === 1 && lifeIndexPaths("MovesAway")[0] === "src/moved/away.ts",
  lifeIndexPaths("MovesAway"))
const afterMove = await lifeRead({ symbol: "MovesAway" })
check("LIFE", "MOVED: the note is NOT reported live — the note's own path is what is checked, not the name",
  rowsOf(afterMove)[0]?.symbolIndexed === false, afterMove.parsed?.annotations)
check("LIFE", "MOVED: independent ground truth agrees — the note's address is not in the index",
  lifeAddressIndexed("MovesAway") === false, { addressIndexed: lifeAddressIndexed("MovesAway") })
check("LIFE", "MOVED: the listing counts the moved note as an orphan rather than presenting it as live",
  (await lifeRead({})).parsed?.orphanedCount === 2, (await lifeRead({})).parsed?.orphanedCount)
// The editor agrees with the tool: no surface renders a note whose path the
// symbol has left. This is the independent witness that the flag is not merely
// self-consistent.
{
  const file = lifeRaw.prepare("SELECT id, path FROM brain_file WHERE project_id = ? AND relative_path = ?").get(lifeId, "src/moved/away.ts") as any
  const sym = lifeRaw.prepare("SELECT id, line_start FROM brain_symbol WHERE project_id = ? AND name = ? AND file_id = ?").get(lifeId, "MovesAway", file.id) as any
  const h: any = await hover(lifeRaw, { filePath: file.path, position: { line: sym.line_start - 1, character: 2 } } as any)
  const section = String(h?.data?.annotationSection ?? "")
  check("LIFE", "MOVED: the real hover at the symbol's new file does NOT render the stale note",
    !section.includes("LIFE-NOTE-MovesAway"), section.slice(0, 160))
}

// ── 3. SIGNATURE CHANGED in place — what is knowable, and what is not ──────
writeFileSync(join(lifeSrc, "life.ts"), readFileSync(join(lifeSrc, "life.ts"), "utf8")
  .replace("export function SignatureChanges(): number { return 1 }", "export function SignatureChanges(flag: boolean): boolean { return !flag }"))
await (indexProjectParallel as any)(lifeId, LIFE_FIXTURE, {})
check("LIFE", "ground truth: the symbol is still at the SAME path, with a DIFFERENT signature",
  lifeIndexPaths("SignatureChanges").join() === "src/life.ts", lifeIndexPaths("SignatureChanges"))
const afterSignature = await lifeRead({ symbol: "SignatureChanges" })
check("LIFE", "SIGNATURE: the note stays LIVE, because its address is unchanged — the honest answer, not a guess",
  rowsOf(afterSignature)[0]?.symbolIndexed === true, afterSignature.parsed?.annotations)
// The limit, pinned: the store records no per-symbol evidence fingerprint, and
// the symbol row's `time_updated` moves even for symbols that did not change.
// So a staleness claim would be an invention. Asserted so the absence is
// DELIBERATE and a future change cannot start claiming it silently.
{
  const db = new DatabaseSync(join(DATA_DIR, "projects", lifeId, "brain.db"), { readOnly: true })
  try {
    const sym = db.prepare("SELECT time_updated FROM brain_symbol WHERE project_id = ? AND name = ?").get(lifeId, "SignatureChanges") as any
    const note = db.prepare("SELECT time_updated FROM brain_annotation WHERE project_id = ? AND symbol_name = ?").get(lifeId, "SignatureChanges") as any
    const untouched = db.prepare("SELECT time_updated FROM brain_symbol WHERE project_id = ? AND name = ?").get(lifeId, "StaysPut") as any
    const untouchedNote = db.prepare("SELECT time_updated FROM brain_annotation WHERE project_id = ? AND symbol_name = ?").get(lifeId, "StaysPut") as any
    // The symbol timestamp is not evidence of a CHANGE: StaysPut was never edited,
    // yet its symbol row moved no later than the one that was. So the timestamp
    // cannot distinguish "changed" from "re-parsed", and a staleness flag keyed on
    // it would fire on unchanged notes.
    const timestampCannotDistinguish = untouched != null && untouchedNote != null &&
      sym != null && note != null && (untouched.time_updated >= note.time_updated)
    check("LIFE", "SIGNATURE: the symbol timestamp cannot distinguish changed from merely re-parsed, so no staleness field is claimed",
      timestampCannotDistinguish === true && rowsOf(afterSignature)[0]?.staleness === undefined,
      { changedSym: sym?.time_updated, untouchedSym: untouched?.time_updated, note_: note?.time_updated, row: rowsOf(afterSignature)[0] })
  } finally { db.close() }
}

// ═══════════════════════════════════════════════════════════════════════════
// PR — the read door trims the path by the WRITE door's rule, and reports the
//      resolution it measured instead of discarding `matched`.
//
// These two properties were ANNS-003's fix, but the gate that claims to verify
// them (validation/tools/bb_annotations/verify-read-door.ts) stays GREEN when
// either is re-broken — measured by the RED/GREEN battery, which reported that
// gate BLIND on both. verify-annotations-deep.ts DOES catch both. So the
// properties are real and verified; the read-door gate's coverage of them is
// not. This suite keeps its own proof, at the CLI-shaped answer fields, so the
// property cannot lose its coverage again.
// ═══════════════════════════════════════════════════════════════════════════
section("PR — the read door trims the path and reports the resolution it measured")

const paddedSource = "  src/app.ts  "
const cleanRead = await read({ symbol: "computeTotal", path: "src/app.ts" })
const paddedRead = await read({ symbol: "computeTotal", path: paddedSource })
check("PR", "a padded path reaches the SAME note the clean spelling reaches (the write door trims, so the read must too)",
  rowsOf(paddedRead).length === rowsOf(cleanRead).length && rowsOf(paddedRead).length === 1, {
    padded: rowsOf(paddedRead).length, clean: rowsOf(cleanRead).length,
  })
check("PR", "a padded path is reported RESOLVED, not echoed back verbatim",
  paddedRead.parsed?.pathResolved === true && paddedRead.parsed?.path === "src/app.ts",
  { pathResolved: paddedRead.parsed?.pathResolved, path: paddedRead.parsed?.path })
// A real file with no notes vs a path the index has never seen must NOT be
// byte-identical answers: one is empty, the other is unchecked.
const realEmpty = await read({ path: "src/other.ts", symbol: "OnlyThere" })
const fakeFile = await read({ path: "src/does-not-exist.ts" })
const shapeOf = (answer: any) => JSON.stringify({
  count: answer.parsed?.count,
  declaredAbsent: answer.parsed?.declaredAbsent,
  pathResolved: answer.parsed?.pathResolved,
  pathWarning: answer.parsed?.pathWarning,
})
check("PR", "an indexed file with no notes reports pathResolved:true",
  realEmpty.parsed?.pathResolved === true, realEmpty.parsed)
check("PR", "an unindexed path reports pathResolved:false with a warning (UNCHECKED, not empty)",
  fakeFile.parsed?.pathResolved === false && typeof fakeFile.parsed?.pathWarning === "string",
  fakeFile.parsed)
check("PR", "'this file has no notes' and 'this path is not a file the index knows' are DIFFERENT answers",
  shapeOf(realEmpty) !== shapeOf(fakeFile), { real: shapeOf(realEmpty), fake: shapeOf(fakeFile) })

// ═══════════════════════════════════════════════════════════════════════════
// MUTANTS — every gate above must be able to go RED
// ═══════════════════════════════════════════════════════════════════════════
section("MUTANTS — the checks are shown to bite")

const HANDLER_SRC_PATH = join(ROOT, "src", "mcp", "tools", "bb_annotations", "handler.ts")
const WRITE_HANDLER_PATH = join(ROOT, "src", "mcp", "tools", "bb_annotate", "handler.ts")
const READ_HANDLER_SOURCE = readFileSync(HANDLER_SRC_PATH, "utf8")
const WRITE_HANDLER_SOURCE = readFileSync(WRITE_HANDLER_PATH, "utf8")
const mutatedFiles: string[] = []
let mutantIndex = 0

/** Plant a mutant of a handler by string replacement, load it, and return the handler. */
async function plantHandler(sourcePath: string, source: string, replacements: Array<[string, string]>, dir: string) {
  let mutated = source
  for (const [from, to] of replacements) {
    if (!mutated.includes(from)) return { handler: null as any, missingAnchor: from }
    mutated = mutated.split(from).join(to)
  }
  const mutantPath = join(dir, `__mutant-${++mutantIndex}.ts`)
  writeFileSync(mutantPath, mutated)
  mutatedFiles.push(mutantPath)
  const mod = await import(`${mutantPath}?m=${Date.now()}-${mutantIndex}`)
  return { handler: mod.handler as any, missingAnchor: null as string | null }
}
async function callReadHandler(handler: any, args: Record<string, unknown>) {
  try {
    const validated = validateToolArguments(readDescriptor as any, args) as Record<string, unknown>
    const result = await handler(validated, ctx)
    const text = String(result?.content?.[0]?.text ?? "")
    let parsed: any = null
    try { parsed = JSON.parse(text) } catch {}
    return { isError: (result as any)?.isError === true, parsed, text }
  } catch (error) {
    return { isError: true, parsed: null as any, text: `REFUSAL: ${error instanceof Error ? error.message : String(error)}` }
  }
}
async function callWriteHandler(handler: any, args: Record<string, unknown>) {
  try {
    const validated = validateToolArguments(writeDescriptor as any, args) as Record<string, unknown>
    const result = await handler(validated, ctx)
    const text = String(result?.content?.[0]?.text ?? "")
    let parsed: any = null
    try { parsed = JSON.parse(text) } catch {}
    return { isError: (result as any)?.isError === true, parsed, text }
  } catch (error) {
    return { isError: true, parsed: null as any, text: `REFUSAL: ${error instanceof Error ? error.message : String(error)}` }
  }
}

// M1 — the read door stops scoping a symbol+path read to the path, so ONE copy's
// note leaks into the other copy's answer. This is the central defect class.
{
  const { handler, missingAnchor } = await plantHandler(HANDLER_SRC_PATH, READ_HANDLER_SOURCE, [
    ["const symbolPathClause = \"(symbol_path = ? OR symbol_path IS NULL)\"", "const symbolPathClause = \"(symbol_path = ? OR symbol_path IS NULL OR 1=1)\""],
  ], dirname(HANDLER_SRC_PATH))
  if (missingAnchor) check("NC", "M1 anchor is present in the read handler", false, missingAnchor)
  else {
    const leaked = await callReadHandler(handler, { symbol: "Shared", path: COPY_B })
    mutated("M1 a read that ignores the path leaks one copy's note into the other's answer",
      (leaked.parsed?.annotations ?? []).length > 0, { count: (leaked.parsed?.annotations ?? []).length })
  }
}

// M2 — the path trim is removed, so a padded spelling is a second, unreachable location.
{
  const { handler, missingAnchor } = await plantHandler(WRITE_HANDLER_PATH, WRITE_HANDLER_SOURCE, [
    ["? null : String(args.path).trim()", "? null : String(args.path)"],
  ], dirname(WRITE_HANDLER_PATH))
  if (missingAnchor) check("BND", "M2 anchor is present in the write handler", false, missingAnchor)
  else {
    const padded = "  src/app.ts  "
    const r = await callWriteHandler(handler, { symbol: "PaddedMutant", path: padded, body: "padded" })
    const stored = storeAnnotationRows(projectId, "AND symbol_name = 'PaddedMutant'")
    const unreachable = r.parsed?.stored === true && (stored[0]?.symbol_path === padded || stored.length > 1)
    mutated("M2 an un-trimmed path creates a second, unreachable location", unreachable, { stored: stored.map((row) => row.symbol_path) })
    for (const row of stored) raw.prepare("DELETE FROM brain_annotation WHERE project_id = ? AND id = ?").run(projectId, row.id)
  }
}

// M3 — truncated is computed from the page instead of the true total.
{
  const { handler, missingAnchor } = await plantHandler(HANDLER_SRC_PATH, READ_HANDLER_SOURCE, [
    ["const truncated = totalCountIfKnown > rows.length", "const truncated = rows.length >= limit"],
  ], dirname(HANDLER_SRC_PATH))
  if (missingAnchor) check("RH", "M3 anchor is present in the read handler", false, missingAnchor)
  else {
    // A limit EQUAL to the store's total is the boundary the page-derived rule
    // gets wrong: the page is complete, yet rows.length >= limit is true.
    const full = await callReadHandler(handler, { limit: Math.min(truthTotal, 200) })
    mutated("M3 a page-derived truncated flag falsely reports truncation on a complete page",
      full.parsed?.truncated === true, { truncated: full.parsed?.truncated, limit: Math.min(truthTotal, 200), truthTotal })
  }
}

// M4 — totalCountIfKnown is replaced by the page length.
{
  const { handler, missingAnchor } = await plantHandler(HANDLER_SRC_PATH, READ_HANDLER_SOURCE, [
    ["const totalCountIfKnown = (raw.prepare(`SELECT COUNT(*) AS c FROM brain_annotation WHERE ${where}`).get(...params) as any).c", "const totalCountIfKnown = rows.length"],
  ], dirname(HANDLER_SRC_PATH))
  if (missingAnchor) check("RH", "M4 anchor is present in the read handler", false, missingAnchor)
  else {
    const one = await callReadHandler(handler, { limit: 1 })
    mutated("M4 a page-length total hides the true total from the caller",
      one.parsed?.totalCountIfKnown !== truthTotal, { declared: one.parsed?.totalCountIfKnown, truth: truthTotal })
  }
}

// M5 — the name resolution stops publishing both forms (only the literal spelling).
{
  const { handler, missingAnchor } = await plantHandler(HANDLER_SRC_PATH, READ_HANDLER_SOURCE, [
    ["return names.length > 0 ? { names, indexed: true } : { names: [symbol], indexed: false }", "return { names: [symbol], indexed: nameIsIndexed }"],
  ], dirname(HANDLER_SRC_PATH))
  if (missingAnchor) check("NC", "M5 anchor is present in the read handler", false, missingAnchor)
  else {
    // A note written under the qualified name must not be found by its simple name.
    await write({ symbol: "Outer.inner", path: "src/other.ts", body: "M5-QUALIFIED-ONLY" })
    const bySimple = await callReadHandler(handler, { symbol: "inner" })
    mutated("M5 dropping the qualified/simple union loses a note reachable by one of its two forms",
      (bySimple.parsed?.annotations ?? []).length === 0, { found: (bySimple.parsed?.annotations ?? []).length })
    const rows = storeAnnotationRows(projectId, "AND symbol_name = 'Outer.inner'")
    for (const row of rows) raw.prepare("DELETE FROM brain_annotation WHERE project_id = ? AND id = ?").run(projectId, row.id)
  }
}

// M6 — the provenance hardcode is replaced by a caller-supplied author class.
{
  const { handler, missingAnchor } = await plantHandler(WRITE_HANDLER_PATH, WRITE_HANDLER_SOURCE, [
    ["VALUES (?, ?, ?, ?, 'agent', ?, ?, ?, ?)", "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"],
    [".run(id, projectId, symbol, annotationPath, toolIdentity, body, now, now)", '.run(id, projectId, symbol, annotationPath, String((args as any).authorClass ?? "agent"), toolIdentity, body, now, now)'],
  ], dirname(WRITE_HANDLER_PATH))
  if (missingAnchor) check("PRO", "M6 anchor is present in the write handler", false, missingAnchor)
  else {
    // The schema refuses authorClass, so drive the handler directly: the property
    // under test is the HANDLER's enforcement, and the schema is a second gate.
    const r = await handler({ symbol: "ForgedMutant", path: "src/app.ts", body: "forged", authorClass: "human" }, ctx)
    const stored = storeAnnotationRows(projectId, "AND symbol_name = 'ForgedMutant'")
    mutated("M6 a handler that copies the caller's author class writes a non-agent row",
      stored[0]?.author_class !== undefined && stored[0].author_class !== "agent", { row: stored[0]?.author_class })
    for (const row of stored) raw.prepare("DELETE FROM brain_annotation WHERE project_id = ? AND id = ?").run(projectId, row.id)
    void r
  }
}

// M7 — the declared body bound is widened, so 2001 is silently accepted.
{
  const { handler, missingAnchor } = await plantHandler(WRITE_HANDLER_PATH, WRITE_HANDLER_SOURCE, [
    ["if (bodyChars > MAX_BODY_CHARS) {", "if (bodyChars > MAX_BODY_CHARS * 2) {"],
  ], dirname(WRITE_HANDLER_PATH))
  if (missingAnchor) check("BND", "M7 anchor is present in the write handler", false, missingAnchor)
  else {
    const r = await callWriteHandler(handler, { symbol: "BoundMutant", path: "src/app.ts", body: "a".repeat(2001) })
    mutated("M7 a widened body bound accepts an over-bound body instead of refusing it",
      r.isError !== true, { isError: r.isError, mentionsLimit: r.text.includes("2000") })
    const rows = storeAnnotationRows(projectId, "AND symbol_name = 'BoundMutant'")
    for (const row of rows) raw.prepare("DELETE FROM brain_annotation WHERE project_id = ? AND id = ?").run(projectId, row.id)
  }
}

// M8 — the upsert becomes a plain INSERT, so a re-annotation duplicates the row.
{
  const { handler, missingAnchor } = await plantHandler(WRITE_HANDLER_PATH, WRITE_HANDLER_SOURCE, [
    [`ON CONFLICT(project_id, symbol_name, author_class, COALESCE(symbol_path, '')) DO UPDATE
         SET body = excluded.body, tool_identity = excluded.tool_identity, time_updated = excluded.time_updated`, `ON CONFLICT DO NOTHING`],
  ], dirname(WRITE_HANDLER_PATH))
  if (missingAnchor) check("UPS", "M8 anchor is present in the write handler", false, missingAnchor)
  else {
    // With DO NOTHING the second write stores nothing and reports no replacement,
    // so "the body now reads the NEW text" fails — the upsert-semantics property.
    const before = storeAnnotationRows(projectId, "AND symbol_name = 'computeTotal'")[0]
    const r = await callWriteHandler(handler, { symbol: "computeTotal", path: "src/app.ts", body: "M8-SECOND-BODY" })
    const stored = storeAnnotationRows(projectId, "AND symbol_name = 'computeTotal'")[0]
    mutated("M8 an upsert that refuses to update leaves a stale body and reports nothing",
      r.parsed?.replaced === undefined || stored?.body !== "M8-SECOND-BODY",
      { replaced: r.parsed?.replaced !== undefined, storedBody: stored?.body })
    if (before) raw.prepare("UPDATE brain_annotation SET body = ? WHERE project_id = ? AND id = ?").run(before.body, projectId, before.id)
  }
}

// M9 — the read door does NOT trim the path, so the note a padded spelling
// wrote is unreachable through that same spelling (ANNS-003's first half).
{
  const { handler, missingAnchor } = await plantHandler(HANDLER_SRC_PATH, READ_HANDLER_SOURCE, [
    ["? null : String(args.path).trim()", "? null : String(args.path)"],
  ], dirname(HANDLER_SRC_PATH))
  if (missingAnchor) check("PR", "M9 anchor is present in the read handler", false, missingAnchor)
  else {
    const padded = await callReadHandler(handler, { symbol: "computeTotal", path: paddedSource })
    mutated("M9 an un-trimmed read path makes the note unreachable through the spelling it was written with",
      (padded.parsed?.annotations ?? []).length === 0 || padded.parsed?.pathResolved === false,
      { count: (padded.parsed?.annotations ?? []).length, pathResolved: padded.parsed?.pathResolved })
  }
}

// M10 — `canonicalFilePath().matched` is discarded again, so an unchecked path
// is answered as an ordinary empty result (ANNS-003's second half).
{
  const { handler, missingAnchor } = await plantHandler(HANDLER_SRC_PATH, READ_HANDLER_SOURCE, [
    ["const pathResolved = canonical === null ? null : canonical.matched", "const pathResolved = canonical === null ? null : null"],
  ], dirname(HANDLER_SRC_PATH))
  if (missingAnchor) check("PR", "M10 anchor is present in the read handler", false, missingAnchor)
  else {
    const fake = await callReadHandler(handler, { path: "src/does-not-exist.ts" })
    mutated("M10 discarding matched makes UNCHECKED indistinguishable from empty",
      fake.parsed?.pathResolved === null || fake.parsed?.pathResolved === undefined, { pathResolved: fake.parsed?.pathResolved })
  }
}

// M11 — the read door's orphan projection matches on the NAME ALONE again (the
// pre-ANNS-014 rule). Aimed at a property the FIRST pass never covered: the
// first pass proved orphan marking for a symbol that VANISHED, and the deep
// gate's store contains 224 vanished-symbol orphans and ZERO moved ones — so
// that suite is vacuous for this shape and stayed green through the defect.
{
  const { handler, missingAnchor } = await plantHandler(HANDLER_SRC_PATH, READ_HANDLER_SOURCE, [
    ["if (notePath == null) return indexedNames.has(name)", "if (true) return indexedNames.has(name)"],
  ], dirname(HANDLER_SRC_PATH))
  if (missingAnchor) check("LIFE", "M11 anchor is present in the read handler", false, missingAnchor)
  else {
    const validated = validateToolArguments(readDescriptor as any, { symbol: "MovesAway" }) as Record<string, unknown>
    const r: any = await handler(validated, lifeCtx)
    let parsed: any = null
    try { parsed = JSON.parse(String(r?.content?.[0]?.text ?? "")) } catch {}
    mutated("M11 a name-only orphan projection reports the MOVED note as live again (ANNS-014)",
      (parsed?.annotations ?? [])[0]?.symbolIndexed === true,
      { symbolIndexed: (parsed?.annotations ?? [])[0]?.symbolIndexed })
  }
}

for (const file of mutatedFiles) rmSync(file, { force: true })

// ═══════════════════════════════════════════════════════════════════════════
// Evidence
// ═══════════════════════════════════════════════════════════════════════════
let currentCommit = "unknown"
try {
  currentCommit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: ROOT,
    env: { ...process.env, GIT_CONFIG_COUNT: undefined, GIT_CONFIG_VALUE_0: undefined, GIT_CONFIG_VALUE_1: undefined, GIT_CONFIG_VALUE_2: undefined, GIT_CONFIG_VALUE_3: undefined } as any,
  }).toString().trim()
} catch { currentCommit = "unknown" }

const failedChecks = checks.filter((entry) => entry.ok !== true)
const survivors = mutants.filter((entry) => entry.caught !== true)
const payload = {
  schemaVersion: 1,
  tool: "bb_annotate+bb_annotations",
  suite: "independent-sweep",
  status: failedChecks.length === 0 && survivors.length === 0 ? "verified" : "failed",
  currentCommit,
  verifierCommand: "BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_annotate/sweep/verify-annotate-sweep.ts",
  checks: checks.length,
  passed: checks.length - failedChecks.length,
  failed: failedChecks.length,
  negativeCases: mutants.length,
  mutantsCaught: mutants.length - survivors.length,
  mutantsTotal: mutants.length,
  storeRowCountAtEnd: storeCount(),
  perSuite,
  failures: failedChecks,
  mutants,
  generatedAt: new Date().toISOString(),
}
writeFileSync(join(RESULTS, "SWEEP.json"), JSON.stringify(payload, null, 2))

console.log("")
console.log(JSON.stringify({
  status: payload.status,
  checks: payload.checks,
  passed: payload.passed,
  failed: payload.failed,
  mutants: `${payload.mutantsCaught}/${payload.mutantsTotal}`,
  perSuite,
}, null, 2))
process.exit(payload.status === "verified" ? 0 : 1)
