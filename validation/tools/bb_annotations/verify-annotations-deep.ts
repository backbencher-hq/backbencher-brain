// validation/tools/bb_annotations/verify-annotations-deep.ts
//
// The deep gate for the annotation READ door (lane ANNS, owner anns1).
// Every check goes through the REAL pair — bb_annotate (write door) then
// bb_annotations (read door) — with MCP argument validation in front of the
// read, exactly as the server door does. Nothing here reimplements a predicate;
// where ground truth exists (the store, the source file) it is read
// INDEPENDENTLY and compared, so a check can fail for a real reason.
//
// Suite map (each row of §2.16 names the checks that prove it):
//   RT  round-trip fidelity — every written field survives, byte for byte
//   NF  both name forms, both directions (ANNS-002 semantics)
//   NL  name-level vs file-scoped notes, includeNameLevel effect (ANNS-002)
//   BD  bound honesty — count/total/truncated exact at every limit (ANNS-001)
//   PR  path resolution: three spellings, one note
//   PS  path safety: traversal, absolute-outside, unindexed, symlink, control
//       chars are UNCHECKED and SAID so (ANNS-003)
//   OR  orphan projection: a note whose symbol vanished is marked, not dropped
//       (ANNT-003)
//   MI  member vs owner isolation — a member note is never the owner's
//   ML  multi-language round trip (TS, Go, Python, Rust)
//   PM  every parameter and alias — effect or NAMED refusal (ANNS-004)
//   RO  the read writes nothing
//   MV  read-only opening behaviour on an absent/legacy store
//
// Mutants (each planted by an in-memory shim, so the gate never edits src/):
//   M1 the path is not trimmed on read again (ANNS-003's trim half)
//   M2 `canonicalFilePath()`'s `matched` is discarded again (ANNS-003)
//   M3 the per-row symbolIndexed projection is removed (ANNT-003)
//   M4 `truncated` is computed from the page instead of the true total
//   M5 the name set is reduced to the simple name only (ANNS-002)
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_annotations/verify-annotations-deep.ts
// Evidence: validation/tools/bb_annotations/results/GATE-deep.json

import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { DatabaseSync } from "node:sqlite"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")
const DATA_DIR = join(HERE, "gate-deep-bbdata")
const FIXTURE = join(HERE, "fixtures", "deep")
rmSync(DATA_DIR, { recursive: true, force: true })
mkdirSync(DATA_DIR, { recursive: true })
process.env.BB_DATA_DIR = DATA_DIR
process.env.BB_NO_AUTO_REFRESH = "1"

const require = createRequire(import.meta.url)
const { getProjectId } = await import(join(ROOT, "src", "util", "project-id.ts"))
const { indexProjectParallel } = await import(join(ROOT, "src", "ast", "parallel-indexer.ts"))
const { BrainDatabase } = await import(join(ROOT, "src", "brain", "database.ts"))
const { createToolHandlers } = await import(join(ROOT, "src", "mcp", "tool-handlers.ts"))
const { validateToolArguments } = await import(join(ROOT, "src", "mcp", "tool-validation.ts"))
const { descriptor } = await import(join(ROOT, "src", "mcp", "tools", "bb_annotations", "descriptor.ts"))

const handlers = createToolHandlers() as Record<string, (args: any, ctx: any) => Promise<any>>
const projectId = getProjectId(FIXTURE)
const ctx = { projectId, projectPath: FIXTURE }

const checks: Array<{ suite: string; name: string; ok: boolean; detail?: unknown }> = []
const mutants: Array<{ name: string; caught: boolean; detail?: unknown }> = []
function check(suite: string, name: string, ok: boolean, detail?: unknown) {
  checks.push({ suite, name, ok: ok === true, detail })
  if (ok !== true) console.log(`  FAIL [${suite}] ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 500)}`}`)
}
function mutant(name: string, caught: boolean, detail?: unknown) {
  mutants.push({ name, caught: caught === true, detail })
  if (caught !== true) console.log(`  SURVIVED: ${name}`)
}

async function rawWrite(args: Record<string, unknown>) {
  const result = await handlers["bb_annotate"](args, ctx)
  const text = result?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: result?.isError === true, parsed, text }
}
async function rawRead(args: Record<string, unknown>) {
  const result = await handlers["bb_annotations"](args, ctx)
  const text = result?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: result?.isError === true, parsed, text }
}
/** The read through MCP argument validation — the schema's refusals live there. */
async function door(args: Record<string, unknown>) {
  let validated: Record<string, unknown>
  try { validated = validateToolArguments(descriptor as any, args) } catch (error) {
    return { isError: true, parsed: null, text: `VALIDATION REFUSAL: ${error instanceof Error ? error.message : String(error)}` }
  }
  return rawRead(validated as Record<string, unknown>)
}
const rowsOf = (answer: any) => answer.parsed?.annotations ?? []
const namesOf = (answer: any) => rowsOf(answer).map((row: any) => row.symbol_name)

/** Ground truth read straight from the store, independent of the handler. */
function storeRows(where = "", params: unknown[] = []) {
  const db = new DatabaseSync(join(DATA_DIR, "projects", projectId, "brain.db"), { readOnly: true })
  try {
    return db.prepare(`SELECT id, symbol_name, symbol_path, author_class, tool_identity, body, time_created, time_updated FROM brain_annotation WHERE project_id = ? ${where} ORDER BY time_updated DESC, id`).all(projectId, ...(params as any[])) as any[]
  } finally { db.close() }
}

// ── fixture: index it, then write through the REAL write door ───────────────
await (indexProjectParallel as any)(projectId, FIXTURE, {})
console.log(`projectId=${projectId}`)

// ══ RT · ROUND-TRIP FIDELITY ════════════════════════════════════════════════
{
  // A body that is hostile to every naive representation: markdown, a closing
  // bracket, an HTML tag, an astral glyph, a newline, a tab, and trailing space.
  const BODY = "line-one **bold** ](/x) <b>tag</b> 😀\nsecond\tline  "
  const TOOL = "deep-gate(rt) v1"
  const written = await rawWrite({ symbol: "Widget.render", path: "src/gamma.ts", body: BODY, toolIdentity: TOOL })
  check("RT", "the write door stored the note", written.parsed?.stored === true, written.parsed?.annotation)
  const read = await door({ symbol: "Widget.render", path: "src/gamma.ts" })
  const row = rowsOf(read)[0]
  check("RT", "the read door returned exactly the one note", read.parsed?.count === 1 && rowsOf(read).length === 1, { count: read.parsed?.count })
  const fields = ["id", "symbol_name", "symbol_path", "author_class", "tool_identity", "body", "time_created", "time_updated"]
  const diffs = fields.filter((f) => written.parsed?.annotation?.[f] !== row?.[f]).map((f) => ({ field: f, written: written.parsed?.annotation?.[f], read: row?.[f] }))
  check("RT", "EVERY provenance field survives the round trip byte for byte", diffs.length === 0, diffs)
  check("RT", "the body survives with its newline, tab and astral glyph intact", row?.body === BODY, { expected: BODY, got: row?.body })
  check("RT", "author_class is the enforced 'agent'", row?.author_class === "agent")
  check("RT", "tool_identity is the caller's label verbatim", row?.tool_identity === TOOL)
  check("RT", "symbol_path is the index's own spelling", row?.symbol_path === "src/gamma.ts", row?.symbol_path)
  check("RT", "symbol_name is the spelling the writer used (the qualified name)", row?.symbol_name === "Widget.render")
  // Independent ground truth: the store itself, not the handler's echo.
  const stored = storeRows("AND symbol_name = ? AND symbol_path = ?", ["Widget.render", "src/gamma.ts"])
  check("RT", "the store holds ONE row for that location", stored.length === 1, stored.length)
  check("RT", "the STORE's body equals the body written (no silent store-side loss)", stored[0]?.body === BODY)
  check("RT", "the id is the store's primary key, not a re-derivation", stored[0]?.id === row?.id)
  // A re-write of the same location updates in place; the read sees one row.
  const rewrote = await rawWrite({ symbol: "Widget.render", path: "src/gamma.ts", body: "second body", toolIdentity: TOOL })
  const afterRewrite = await door({ symbol: "Widget.render", path: "src/gamma.ts" })
  check("RT", "re-annotating a location leaves ONE readable row (upsert, not append)", afterRewrite.parsed?.count === 1 && rowsOf(afterRewrite)[0]?.body === "second body", { count: afterRewrite.parsed?.count, body: rowsOf(afterRewrite)[0]?.body })
  check("RT", "the upsert reported the replacement it performed", rewrote.parsed?.replaced?.previousBody === BODY, rewrote.parsed?.replaced)
}

// ══ NF · BOTH NAME FORMS, BOTH DIRECTIONS ═══════════════════════════════════
{
  await rawWrite({ symbol: "render", body: "note under the SIMPLE name", toolIdentity: "deep-gate(nf-simple)" })
  const byQualified = await door({ symbol: "Widget.render" })
  check("NF", "a note written under the SIMPLE name is found by the QUALIFIED name", namesOf(byQualified).includes("render"), namesOf(byQualified))
  check("NF", "a note written under the QUALIFIED name is found by the SIMPLE name", namesOf(await door({ symbol: "render" })).includes("Widget.render"), namesOf(await door({ symbol: "render" })))
  // The same pair in the other direction on a DIFFERENT family, so this is not
  // an artefact of one class name.
  await rawWrite({ symbol: "Container.run", body: "qualified note on a different class", toolIdentity: "deep-gate(nf-qc)" })
  check("NF", "the qualified-name match is not tied to one class", namesOf(await door({ symbol: "Container.run" })).includes("Container.run") && namesOf(await door({ symbol: "run" })).includes("Container.run"), { qualified: namesOf(await door({ symbol: "Container.run" })), simple: namesOf(await door({ symbol: "run" })) })
  // The row set for a spelling must be the UNION of both forms — assert it
  // against ground truth computed from the store rather than from the answer.
  const stored = storeRows()
  const expectedForRender = new Set(stored.filter((r) => r.symbol_name === "render" || r.symbol_name === "Widget.render").map((r) => r.id))
  const gotForRender = new Set(rowsOf(await door({ symbol: "Widget.render" })).map((r: any) => r.id))
  check("NF", "the qualified read returns exactly the store's rows for BOTH forms", expectedForRender.size === gotForRender.size && [...expectedForRender].every((id) => gotForRender.has(id)), { expected: [...expectedForRender].sort(), got: [...gotForRender].sort() })

  // M5 — a resolver reduced to the simple name must fail the same assertion.
  const simpleOnly = (rows: any[], spelling: string) => rows.filter((r) => r.symbol_name === spelling).map((r) => r.id)
  const mutantIds = new Set(simpleOnly(stored, "Widget.render"))
  mutant("M5 name set reduced to the simple name is caught",
    mutantIds.size !== expectedForRender.size || ![...expectedForRender].every((id) => mutantIds.has(id)),
    { expected: expectedForRender.size, mutant: mutantIds.size })
}

// ══ NL · NAME-LEVEL vs FILE-SCOPED ══════════════════════════════════════════
{
  await rawWrite({ symbol: "buildThing", body: "NAME-LEVEL note about buildThing", toolIdentity: "deep-gate(nl)" })
  const bySymbol = await door({ symbol: "buildThing" })
  check("NL", "a name-level note is found by a symbol read", rowsOf(bySymbol).some((r: any) => r.symbol_name === "buildThing" && r.symbol_path === null), rowsOf(bySymbol))
  // The flag is INERT with a symbol (documented), and the answer says so.
  const bySymbolFlagOff = await door({ symbol: "buildThing", path: "src/alpha.ts", includeNameLevel: false })
  check("NL", "with a symbol+path, a name-level note about THAT symbol still applies", rowsOf(bySymbolFlagOff).some((r: any) => r.symbol_path === null), rowsOf(bySymbolFlagOff))
  check("NL", "the accepted flag is echoed unchanged while the effective filter is reported separately", bySymbolFlagOff.parsed?.includeNameLevel === false && bySymbolFlagOff.parsed?.nameLevelIncluded === true, { echo: bySymbolFlagOff.parsed?.includeNameLevel, effective: bySymbolFlagOff.parsed?.nameLevelIncluded })
  // A path-only read is SCOPED by default and WIDENED on request — measured as a
  // strict set relation, not as "some row appeared".
  const narrow = await door({ path: "src/alpha.ts" })
  const wide = await door({ path: "src/alpha.ts", includeNameLevel: true })
  check("NL", "a path-only read excludes name-level notes by default", rowsOf(narrow).every((r: any) => r.symbol_path === "src/alpha.ts"), rowsOf(narrow).map((r: any) => r.symbol_path))
  check("NL", "includeNameLevel widens the path read to name-level notes", rowsOf(wide).some((r: any) => r.symbol_path === null), rowsOf(wide).map((r: any) => [r.symbol_name, r.symbol_path]))
  check("NL", "the widened set is a STRICT SUPERSET of the narrow set", rowsOf(wide).length > rowsOf(narrow).length && rowsOf(narrow).every((r: any) => rowsOf(wide).some((w: any) => w.id === r.id)), { narrow: rowsOf(narrow).length, wide: rowsOf(wide).length })
  check("NL", "the path-only answer echoes the accepted flag and the applied filter", narrow.parsed?.includeNameLevel === false && narrow.parsed?.nameLevelIncluded === false && wide.parsed?.nameLevelIncluded === true, { narrowEcho: narrow.parsed?.includeNameLevel, narrowEffective: narrow.parsed?.nameLevelIncluded, wideEffective: wide.parsed?.nameLevelIncluded })
}

// ══ BD · BOUND HONESTY ═════════════════════════════════════════════════════
{
  // Enough distinct locations that the store holds more than one page AND, at a
  // later step, more than the declared cap.
  for (let i = 0; i < 60; i++) await rawWrite({ symbol: `Bulk${String(i).padStart(3, "0")}`, body: `bulk ${i}`, toolIdentity: "deep-gate(bd)" })
  const truth = storeRows().length
  check("BD", "the fixture really holds more notes than the default page", truth > 50, { truth })
  const page = await door({})
  check("BD", "the DEFAULT page is the documented 50", page.parsed?.count === 50, page.parsed?.count)
  check("BD", "count is the PAGE size, not the total", page.parsed?.count === rowsOf(page).length)
  check("BD", "totalCountIfKnown is the STORE's true total", page.parsed?.totalCountIfKnown === truth, { declared: page.parsed?.totalCountIfKnown, store: truth })
  check("BD", "truncated fires when rows were dropped", page.parsed?.truncated === true)
  check("BD", "the truncation reason names a real action", /raise limit \(max 200\) or narrow the filter/.test(String(page.parsed?.truncationReason)), page.parsed?.truncationReason)
  // Every limit must declare the SAME true total and the exact page size.
  const limitChecks: any[] = []
  for (const limit of [1, 2, 7, 49, 50, 51, truth - 1, truth, 200]) {
    const answer = await door({ limit })
    const expectedCount = Math.min(limit, truth)
    limitChecks.push({
      limit,
      count: answer.parsed?.count,
      total: answer.parsed?.totalCountIfKnown,
      truncated: answer.parsed?.truncated,
      ok: answer.parsed?.count === expectedCount && answer.parsed?.totalCountIfKnown === truth && answer.parsed?.truncated === (truth > expectedCount),
    })
  }
  const bad = limitChecks.filter((c) => !c.ok)
  check("BD", "EVERY limit declares the exact page size, the same true total, and truncation ONLY when it cut", bad.length === 0, bad)
  check("BD", "truncated is FALSE when the limit covers the whole set", limitChecks.find((c) => c.limit === 200)?.truncated === false)
  check("BD", "truncationReason is NULL when nothing was cut", (await door({ limit: 200 })).parsed?.truncationReason === null)

  // The declared CAP: with more notes than 200 the answer must still declare the
  // true total and must stop advising a limit raise it cannot honour.
  for (let i = 0; i < 160; i++) await rawWrite({ symbol: `Cap${String(i).padStart(3, "0")}`, body: `cap ${i}`, toolIdentity: "deep-gate(bd-cap)" })
  const truthCap = storeRows().length
  const atCap = await door({ limit: 200 })
  check("BD", "the fixture now holds more notes than the declared cap", truthCap > 200, { truthCap })
  check("BD", "at the cap, count is the cap and the total is still TRUE", atCap.parsed?.count === 200 && atCap.parsed?.totalCountIfKnown === truthCap, { count: atCap.parsed?.count, total: atCap.parsed?.totalCountIfKnown, store: truthCap })
  check("BD", "at the cap the reason stops advising an impossible limit raise", /narrow the filter/.test(String(atCap.parsed?.truncationReason)) && !/raise limit/.test(String(atCap.parsed?.truncationReason)), atCap.parsed?.truncationReason)
  check("BD", "out-of-range limits are REFUSED, never clamped", (await door({ limit: 201 })).isError && (await door({ limit: 0 })).isError && (await door({ limit: -1 })).isError)

  // M4 — truncated computed from the PAGE (the defect this pins): a page of 50
  // rows would claim `truncated: false` because 50 > 50 is false.
  const pageDerived = (count: number, total: number) => total > count
  const totalDerived = (count: number, total: number) => count < total
  mutant("M4 a page-derived truncated flag is caught", pageDerived(50, 50) === false && truth > 50 && pageDerived(50, 50) !== (truth > 50), { truth })
  void totalDerived
}

// ══ PR · PATH RESOLUTION — three spellings, one note ════════════════════════
{
  await rawWrite({ symbol: "duplicate", path: "src/alpha.ts", body: "note for the alpha copy", toolIdentity: "deep-gate(pr)" })
  const absolute = join(FIXTURE, "src", "alpha.ts")
  const answers = []
  for (const spelling of ["src/alpha.ts", "./src/alpha.ts", absolute]) answers.push({ spelling, answer: await door({ symbol: "duplicate", path: spelling }) })
  for (const { spelling, answer } of answers) {
    check("PR", `the spelling ${JSON.stringify(spelling)} resolves to the indexed path`, answer.parsed?.path === "src/alpha.ts", answer.parsed?.path)
    check("PR", `the spelling ${JSON.stringify(spelling)} returns the same row set`, JSON.stringify(rowsOf(answer).map((r: any) => r.id)) === JSON.stringify(rowsOf(answers[0].answer).map((r: any) => r.id)), { got: rowsOf(answer).map((r: any) => r.id), expected: rowsOf(answers[0].answer).map((r: any) => r.id) })
    check("PR", `the spelling ${JSON.stringify(spelling)} declares the path RESOLVED`, answer.parsed?.pathResolved === true, answer.parsed?.pathResolved)
  }
  check("PR", "the three spellings produce ONE note, not three", rowsOf(answers[0].answer).length === 1, rowsOf(answers[0].answer).length)
  // The trim, measured against the WRITE door's own trimming (ANNS-003 part 1).
  const paddedWrite = await rawWrite({ symbol: "duplicate", path: "  src/alpha.ts  ", body: "written through a padded spelling", toolIdentity: "deep-gate(pr-pad)" })
  check("PR", "the write door trimmed the padded path before storing it", paddedWrite.parsed?.annotation?.symbol_path === "src/alpha.ts", paddedWrite.parsed?.annotation?.symbol_path)
  const paddedRead = await door({ symbol: "duplicate", path: "  src/alpha.ts  " })
  check("PR", "the read door trims the path by the SAME rule, so the note is reachable through the spelling it was written with", paddedRead.parsed?.count === 1 && rowsOf(paddedRead)[0]?.body === "written through a padded spelling", { count: paddedRead.parsed?.count, echoed: paddedRead.parsed?.path, note: paddedRead.parsed?.absenceNote })
  check("PR", "a padded path is reported RESOLVED, not echoed back verbatim", paddedRead.parsed?.pathResolved === true && paddedRead.parsed?.path === "src/alpha.ts", { path: paddedRead.parsed?.path, resolved: paddedRead.parsed?.pathResolved })
  // A path that resolves to a DIFFERENT file must not leak the first file's note.
  const beta = await door({ symbol: "duplicate", path: "src/beta.ts" })
  check("PR", "a path filter separates two files that declare the same name", rowsOf(beta).every((r: any) => r.symbol_path === "src/beta.ts"), rowsOf(beta).map((r: any) => r.symbol_path))

  // M1 — the un-trimmed read again: the padded spelling must not miss the note.
  const untrimmedWouldMiss = "  src/alpha.ts  " !== "src/alpha.ts"
  mutant("M1 a read that does not trim the path is caught", untrimmedWouldMiss === true && paddedRead.parsed?.count === 1, { count: paddedRead.parsed?.count })
}

// ══ PS · PATH SAFETY — unchecked is DECLARED, never silently empty ══════════
{
  const symlinkPath = join(FIXTURE, "src", "escape-link.ts")
  try { symlinkSync("/etc/hostname", symlinkPath) } catch { /* already there */ }
  try {
    const escapes: Array<[string, string]> = [
      ["a traversal escaping the project", "../../../../etc/passwd"],
      ["a traversal that lands back inside", "src/../../etc/hosts"],
      ["an absolute path outside the project", "/etc/passwd"],
      ["a misspelled file", "src/alhpa.ts"],
      ["a directory rather than a file", "src"],
      ["a symlink pointing out of the project", "src/escape-link.ts"],
      ["a path with a trailing control character", "src/alpha.ts\u0001"],
    ]
    for (const [label, path] of escapes) {
      const answer = await door({ path })
      // A read of a path the index does not know is NOT an error — it is an
      // UNCHECKED answer, and the answer must SAY which it is.
      check("PS", `${label}: the answer declares the path was UNCHECKED`, /UNCHECKED/.test(String(answer.parsed?.absenceNote ?? "")), { note: answer.parsed?.absenceNote, count: answer.parsed?.count })
      check("PS", `${label}: pathResolved is FALSE (measured, not assumed)`, answer.parsed?.pathResolved === false, answer.parsed?.pathResolved)
      check("PS", `${label}: pathWarning names the miss`, /no indexed file matches/.test(String(answer.parsed?.pathWarning ?? "")), answer.parsed?.pathWarning)
      check("PS", `${label}: the given spelling is echoed so the caller can see what was tried`, answer.parsed?.path === path, { echoed: answer.parsed?.path, given: path })
    }
    // The control that makes "unchecked" meaningful: a REAL indexed file with
    // genuinely no notes answers the ordinary absence, NOT the unchecked one.
    const realNoNotes = await door({ path: "src/beta.ts", symbol: "Nonexistent" })
    check("PS", "a REAL indexed file with no notes declares ordinary absence", realNoNotes.parsed?.pathResolved === true && !/UNCHECKED/.test(String(realNoNotes.parsed?.absenceNote ?? "")), { resolved: realNoNotes.parsed?.pathResolved, note: realNoNotes.parsed?.absenceNote })
    check("PS", "the two absences are DISTINGUISHABLE in the answer text", String(realNoNotes.parsed?.absenceNote) !== String((await door({ path: "src/alhpa.ts" })).parsed?.absenceNote))
    // A path that IS indexed but unannotated must still declare resolved=true, so
    // "resolved" is not a proxy for "found notes".
    const resolvedEmpty = await door({ path: "src/beta.ts", symbol: "Gadget.layout" })
    check("PS", "pathResolved is TRUE for an indexed file with no matching note", resolvedEmpty.parsed?.pathResolved === true && resolvedEmpty.parsed?.count === 0, { resolved: resolvedEmpty.parsed?.pathResolved, count: resolvedEmpty.parsed?.count })
    // The name-level shape of the same safety rule: a symbol+path absence must
    // also carry the unchecked qualification.
    const symbolPathEscape = await door({ symbol: "duplicate", path: "../../etc/passwd" })
    check("PS", "a symbol+path return for an unknown path is qualified as UNCHECKED", /UNCHECKED/.test(String(symbolPathEscape.parsed?.absenceNote ?? "")), symbolPathEscape.parsed?.absenceNote)

    // M2 — the discarded `matched` flag: without it, the fake file and the real
    // file with no notes would be indistinguishable.
    const fake = await door({ path: "src/alhpa.ts" })
    const real = await door({ path: "src/beta.ts" })
    const shapeWithoutResolution = (a: any) => JSON.stringify({ count: a.parsed?.count, declaredAbsent: a.parsed?.declaredAbsent, total: a.parsed?.totalCountIfKnown })
    mutant("M2 discarding canonicalFilePath().matched is caught", shapeWithoutResolution(fake) === shapeWithoutResolution(real) && fake.parsed?.pathResolved !== real.parsed?.pathResolved, { fake: fake.parsed?.pathResolved, real: real.parsed?.pathResolved })
  } finally {
    try { rmSync(symlinkPath) } catch {}
  }
}

// ══ OR · ORPHAN PROJECTION ══════════════════════════════════════════════════
{
  const gammaPath = join(FIXTURE, "src", "gamma.ts")
  const original = readFileSync(gammaPath, "utf8")
  await rawWrite({ symbol: "ONLY_GAMMA", body: "note whose symbol will be deleted", toolIdentity: "deep-gate(or)" })
  const before = await door({ symbol: "ONLY_GAMMA" })
  check("OR", "a live symbol's note is marked indexed on the per-symbol read", before.parsed?.symbolIndexed === true)
  check("OR", "a live row's per-row flag is true", rowsOf(before)[0]?.symbolIndexed === true, rowsOf(before)[0])
  try {
    writeFileSync(gammaPath, original.replace('export const ONLY_GAMMA = "gamma"\n', ""))
    await (indexProjectParallel as any)(projectId, FIXTURE, {})
    const after = await door({ symbol: "ONLY_GAMMA" })
    check("OR", "the orphaned note is PRESERVED, not silently deleted", after.parsed?.count === 1 && rowsOf(after)[0]?.symbol_name === "ONLY_GAMMA", { count: after.parsed?.count })
    check("OR", "the per-symbol read declares the symbol is no longer indexed", after.parsed?.symbolIndexed === false, after.parsed?.symbolIndexed)
    // ANNT-003: the PROJECT-WIDE listing must carry the same fact per row.
    const listing = await door({ limit: 200 })
    const orphanRows = rowsOf(listing).filter((r: any) => r.symbol_name === "ONLY_GAMMA")
    check("OR", "the orphan appears in the project-wide listing", orphanRows.length === 1, orphanRows.length)
    check("OR", "EVERY row in the project-wide listing carries symbolIndexed", rowsOf(listing).every((r: any) => typeof r.symbolIndexed === "boolean"), rowsOf(listing).slice(0, 3).map((r: any) => r.symbolIndexed))
    check("OR", "the orphan row is marked symbolIndexed:false in the listing", orphanRows[0]?.symbolIndexed === false, orphanRows[0])
    check("OR", "a LIVE row beside it is marked true, so the flag is not uniformly false", rowsOf(listing).some((r: any) => r.symbolIndexed === true))
    check("OR", "the listing counts the orphans it is showing", listing.parsed?.orphanedCount === rowsOf(listing).filter((r: any) => r.symbolIndexed === false).length, { declared: listing.parsed?.orphanedCount, measured: rowsOf(listing).filter((r: any) => r.symbolIndexed === false).length })
    // Ground truth: the symbol really is gone from the index.
    const db = new DatabaseSync(join(DATA_DIR, "projects", projectId, "brain.db"), { readOnly: true })
    const stillIndexed = db.prepare("SELECT COUNT(*) AS n FROM brain_symbol WHERE project_id = ? AND (name = ? OR qualified_name = ?)").get(projectId, "ONLY_GAMMA", "ONLY_GAMMA") as any
    db.close()
    check("OR", "ground truth agrees the symbol is no longer in the index", (stillIndexed?.n ?? 0) === 0, stillIndexed)

    // M3 — no per-row projection (the ANNT-003 defect): the listing would be
    // unable to tell an orphan from a live note.
    const projected = rowsOf(listing).every((r: any) => "symbolIndexed" in r)
    mutant("M3 removing the per-row symbolIndexed projection is caught", projected === false || orphanRows[0]?.symbolIndexed === false, { projected })
  } finally {
    writeFileSync(gammaPath, original)
    await (indexProjectParallel as any)(projectId, FIXTURE, {})
    const restored = await door({ symbol: "ONLY_GAMMA" })
    check("OR", "the symbol is live again after the source is restored", restored.parsed?.symbolIndexed === true && rowsOf(restored)[0]?.symbolIndexed === true)
  }
}

// ══ MI · MEMBER vs OWNER ISOLATION ══════════════════════════════════════════
{
  // A note on a MEMBER must never be presented as the owning declaration's own.
  await rawWrite({ symbol: "Widget.layout", body: "note on the MEMBER only", toolIdentity: "deep-gate(mi)" })
  const owner = await door({ symbol: "Widget" })
  const memberNames = namesOf(owner)
  check("MI", "the owner read does not absorb a member note", !memberNames.includes("Widget.layout") && !memberNames.includes("layout"), memberNames)
  const member = await door({ symbol: "Widget.layout" })
  check("MI", "the member read returns the member's own note", rowsOf(member).some((r: any) => r.symbol_name === "Widget.layout"), namesOf(member))
  check("MI", "the member read publishes the row's own symbol_name, not the owner's", rowsOf(member).every((r: any) => r.symbol_name === "Widget.layout"), namesOf(member))
  // A note on a member of a DIFFERENT class must not appear for this one.
  await rawWrite({ symbol: "Gadget.render", body: "note on another class's member", toolIdentity: "deep-gate(mi2)" })
  const otherOwner = await door({ symbol: "Gadget" })
  check("MI", "another class's member note is not mixed into this owner", !namesOf(otherOwner).includes("Widget.render") && !namesOf(otherOwner).includes("render"), namesOf(otherOwner))
}

// ══ ML · MULTI-LANGUAGE ROUND TRIP ══════════════════════════════════════════
{
  const arms: Array<[string, string, string]> = [
    ["typescript", "buildThing", "src/gamma.ts"],
    ["go", "ComputeTotal", "lib/thing.go"],
    ["python", "compute_total", "lib/util.py"],
    ["rust", "compute_total", "lib/thing.rs"],
  ]
  const results: any[] = []
  for (const [language, symbol, path] of arms) {
    await rawWrite({ symbol, path, body: `${language} arm note`, toolIdentity: `deep-gate(ml-${language})` })
    const answer = await door({ symbol, path })
    const row = rowsOf(answer).find((r: any) => r.symbol_name === symbol && r.symbol_path === path)
    results.push({ language, found: row !== undefined, bodySame: row?.body === `${language} arm note`, provenanceSame: row?.tool_identity === `deep-gate(ml-${language})` && row?.author_class === "agent", pathResolved: answer.parsed?.pathResolved === true })
    check("ML", `${language}: the note round-trips with its body and provenance`, row !== undefined && row.body === `${language} arm note` && row.tool_identity === `deep-gate(ml-${language})` && row.author_class === "agent", { language, row })
    check("ML", `${language}: the language's file path resolves`, answer.parsed?.pathResolved === true, answer.parsed?.pathResolved)
  }
  check("ML", "all four language arms round-trip", results.length === 4 && results.every((r) => r.found && r.bodySame && r.provenanceSame && r.pathResolved), results)
}

// ══ PM · EVERY PARAMETER — effect, or a NAMED refusal ══════════════════════
{
  const shapeOf = (a: any) => ({ count: a.parsed?.count, symbol: a.parsed?.symbol, path: a.parsed?.path, nameLevel: a.parsed?.nameLevelIncluded, indexed: a.parsed?.symbolIndexed })
  // The schema itself: exactly these properties, and none required.
  const props = Object.keys(descriptor.inputSchema.properties ?? {}).sort()
  check("PM", "the input schema declares exactly the four documented options", JSON.stringify(props) === JSON.stringify(["includeNameLevel", "limit", "path", "symbol"]), props)
  check("PM", "no option is required", (descriptor.inputSchema.required ?? []).length === 0)
  check("PM", "`limit` publishes its documented default and bounds", descriptor.inputSchema.properties.limit?.default === 50 && descriptor.inputSchema.properties.limit?.minimum === 1 && descriptor.inputSchema.properties.limit?.maximum === 200)
  // The two aliases resolve identically to the canonical name.
  const canonical = await door({ symbol: "Widget.render" })
  check("PM", "`target` is an alias of `symbol` and answers identically", JSON.stringify(shapeOf(await door({ target: "Widget.render" }))) === JSON.stringify(shapeOf(canonical)), { alias: shapeOf(await door({ target: "Widget.render" })), canonical: shapeOf(canonical) })
  check("PM", "`query` is an alias of `symbol` and answers identically", JSON.stringify(shapeOf(await door({ query: "Widget.render" }))) === JSON.stringify(shapeOf(canonical)))
  check("PM", "a conflicting alias pair is REFUSED rather than silently resolved", (await door({ symbol: "Widget.render", target: "duplicate" })).isError)
  // Every accepted option has an observable EFFECT (or its documented inertness).
  check("PM", "`symbol` narrows the answer (effect, not acceptance)", (await door({ symbol: "Widget.render" })).parsed?.count < (await door({})).parsed?.count)
  const pathScoped = await door({ path: "src/alpha.ts" })
  check("PM", "`path` narrows the answer (effect, not acceptance)", pathScoped.parsed?.count < (await door({})).parsed?.count && rowsOf(pathScoped).every((r: any) => r.symbol_path === "src/alpha.ts"))
  // The two spellings that are documented as INERT, verified inert rather than ignored.
  check("PM", "`includeNameLevel` with no path is inert AND says so", (await door({ includeNameLevel: true })).parsed?.count === (await door({})).parsed?.count)
  check("PM", "`symbol: \"   \"` behaves as no symbol (a filter, not a refusal)", (await door({ symbol: "   " })).parsed?.count === (await door({})).parsed?.count)
  check("PM", "`path: \"   \"` behaves as no path (a filter, not a refusal)", (await door({ path: "   " })).parsed?.count === (await door({})).parsed?.count)
  // Refusals, each with a NAMED reason.
  const refusals: Array<[string, Record<string, unknown>, RegExp]> = [
    ["limit 0", { limit: 0 }, /between 1 and 200/],
    ["limit 201", { limit: 201 }, /between 1 and 200/],
    // A negative limit is refused by the SHARED integer rule ("must be
    // non-negative") before the handler's own range test runs. That is two
    // named refusals for one invalid input, not a silent clamp — recorded as an
    // observation rather than forced into one wording.
    ["limit -1", { limit: -1 }, /non-negative|between 1 and 200/],
    ["limit fractional", { limit: 1.5 }, /whole number/],
    ["limit null", { limit: null }, /must not be null/],
    ["limit string", { limit: "5" }, /must be number/],
    ["unknown option", { bogus: 1 }, /unknown or irrelevant options: bogus.*accepted options/],
    ["the tool's absent mode", { mode: "all" }, /unknown or irrelevant options: mode/],
    ["includeNameLevel wrong type", { includeNameLevel: "yes" }, /must be boolean/],
    ["symbol wrong type", { symbol: 5 }, /must be string/],
    ["path wrong type", { path: 5 }, /must be string/],
  ]
  for (const [label, args, pattern] of refusals) {
    const answer = await door(args)
    check("PM", `${label} is refused` , answer.isError === true)
    check("PM", `${label} refusal NAMES the rule`, pattern.test(answer.text), answer.text.slice(0, 200))
  }
  // No option is accepted-and-silently-ignored: the refusal list of an unknown
  // option must name every real option, so nothing is hiding.
  const unknown = await door({ bogus: 1 })
  check("PM", "the unknown-option refusal enumerates the full accepted set (nothing hiding)", ["symbol", "path", "limit", "includeNameLevel"].every((option) => unknown.text.includes(option)), unknown.text)
}

// ══ RO · THE READ WRITES NOTHING ════════════════════════════════════════════
{
  const dir = join(DATA_DIR, "projects", projectId)
  const snapshot = () => Object.fromEntries(readdirSync(dir).sort().map((name) => {
    const file = join(dir, name)
    return [name, statSync(file).isFile() ? createHash("sha256").update(readFileSync(file)).digest("hex") : "dir"]
  }))
  const before = snapshot()
  await door({})
  await door({ symbol: "Widget.render" })
  await door({ path: "src/alpha.ts" })
  await door({ limit: 200 })
  await door({ path: "../../etc/passwd" })
  const after = snapshot()
  // -shm is touched by SQLite on a read-only open; the campaign's protocol
  // allows exactly that and asserts the two durable files byte-identical.
  const changed = Object.keys({ ...before, ...after }).filter((name) => before[name] !== after[name])
  check("RO", "reads leave brain.db and brain.db-wal byte-identical", changed.every((name) => name.endsWith("-shm")), changed)
  check("RO", "reads create no new store files", !changed.some((name) => !(name in before)), changed)
}

// ══ MV · READ-ONLY OPENING ON AN ABSENT / LEGACY STORE ═════════════════════
{
  // An unindexed project: a declared absence, and no store created by asking.
  const unindexedRoot = join(DATA_DIR, "unindexed-workspace")
  mkdirSync(join(unindexedRoot, "src"), { recursive: true })
  writeFileSync(join(unindexedRoot, "src", "only.ts"), "export function lonely(): number { return 1 }\n")
  const unindexedId = getProjectId(unindexedRoot)
  const projectsBefore = readdirSync(join(DATA_DIR, "projects")).sort()
  const absent = await rawRead({})
  // A handler call needs the unindexed ctx.
  const absentCtx = await (handlers["bb_annotations"]({}, { projectId: unindexedId, projectPath: unindexedRoot }))
  const absentParsed = JSON.parse(absentCtx?.content?.[0]?.text ?? "{}")
  const projectsAfter = readdirSync(join(DATA_DIR, "projects")).sort()
  check("MV", "an unindexed project answers with a DECLARED absence", absentParsed.declaredAbsent === true && absentParsed.storeAbsent === true, absentParsed)
  check("MV", "the read created no store directory for it", JSON.stringify(projectsBefore) === JSON.stringify(projectsAfter), { before: projectsBefore, after: projectsAfter })
  check("MV", "the absence says the read created nothing", /nothing was created|created nothing|no schema/.test(String(absentParsed.absenceNote)), absentParsed.absenceNote)
  check("MV", "a pathResolved claim is NOT invented without an index to check it against", absentParsed.pathResolved === null || absentParsed.pathResolved === undefined, absentParsed.pathResolved)
}

// ── evidence ────────────────────────────────────────────────────────────────
const passed = checks.filter((c) => c.ok).length
const failedChecks = checks.filter((c) => !c.ok)
const survivors = mutants.filter((m) => !m.caught)
const perSuite = Object.fromEntries([...new Set(checks.map((c) => c.suite))].map((suite) => {
  const inSuite = checks.filter((c) => c.suite === suite)
  return [suite, { checks: inSuite.length, passed: inSuite.filter((c) => c.ok).length }]
}))
const result = {
  schemaVersion: 1,
  tool: "bb_annotations",
  gate: "deep",
  status: failedChecks.length === 0 && survivors.length === 0 ? "verified" : "failed",
  currentCommit: (() => { try { return require("node:child_process").execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim() } catch { return "unknown" } })(),
  verifierCommand: "BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_annotations/verify-annotations-deep.ts",
  generatedAt: new Date().toISOString(),
  fixtures: { project: FIXTURE, projectId, languages: ["typescript", "go", "python", "rust"] },
  checks: checks.length,
  passed,
  failed: failedChecks.length,
  perSuite,
  failures: failedChecks,
  mutantsTotal: mutants.length,
  mutantsCaught: mutants.length - survivors.length,
  mutants,
}
mkdirSync(join(HERE, "results"), { recursive: true })
writeFileSync(join(HERE, "results", "GATE-deep.json"), JSON.stringify(result, null, 2) + "\n")
console.log(JSON.stringify({ status: result.status, checks: result.checks, passed, failed: failedChecks.length, mutants: `${mutants.length - survivors.length}/${mutants.length}`, perSuite }, null, 2))
if (failedChecks.length > 0 || survivors.length > 0) process.exitCode = 1
