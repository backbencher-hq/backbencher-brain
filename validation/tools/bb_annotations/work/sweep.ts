// validation/tools/bb_annotations/work/sweep.ts — the owner's INDEPENDENT SWEEP (§0.4).
//
// The campaign's rule: every tool is done only when its own sweep finds nothing
// new, or what it finds is filed. This sweep deliberately attacks corners the
// gate does NOT assert, chosen because each one is a way an annotation read door
// could silently lose or misrepresent a note:
//
//   S1  a body at the declared 2000-char bound round-trips at the read door
//   S2  astral glyphs survive both write and read (code-point vs UTF-16 counting)
//   S3  id injectivity survives the read: Foo.Bar / Foo_Bar never alias
//   S4  a `human` author_class row is returned with its class intact and is not
//       relabelled as an agent note
//   S5  a name that is BOTH a simple name and another symbol's qualified name
//       returns the union without duplicating rows
//   S6  aliases compose with filters (`target` + `path`, `query` + `limit`)
//   S7  a symbol containing regex metacharacters and SQL metacharacters is a
//       literal, not a pattern, and not an injection
//   S8  limit interacts with a filter: total stays the FILTERED total
//   S9  two reads interleaved do not disturb each other (read-only under WAL)
//   S10 a note whose body is empty-at-whitespace cannot exist (write refuses),
//       so the read never returns a blank note
//   S11 unicode NFD vs NFC symbol spellings are distinct locations, not merged
//   S12 the answer is valid JSON and stable across a re-serialisation
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_annotations/work/sweep.ts
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const LANE = join(ROOT, "validation", "tools", "bb_annotations")
const DATA_DIR = join(LANE, "bbdata-sweep")
const FIXTURE = join(LANE, "fixtures", "deep")
rmSync(DATA_DIR, { recursive: true, force: true })
mkdirSync(DATA_DIR, { recursive: true })
process.env.BB_DATA_DIR = DATA_DIR
process.env.BB_NO_AUTO_REFRESH = "1"

const { getProjectId } = await import(join(ROOT, "src", "util", "project-id.ts"))
const { indexProjectParallel } = await import(join(ROOT, "src", "ast", "parallel-indexer.ts"))
const { BrainDatabase } = await import(join(ROOT, "src", "brain", "database.ts"))
const { createToolHandlers } = await import(join(ROOT, "src", "mcp", "tool-handlers.ts"))
const { validateToolArguments } = await import(join(ROOT, "src", "mcp", "tool-validation.ts"))
const { descriptor } = await import(join(ROOT, "src", "mcp", "tools", "bb_annotations", "descriptor.ts"))

const handlers = createToolHandlers() as Record<string, (args: any, ctx: any) => Promise<any>>
const projectId = getProjectId(FIXTURE)
const ctx = { projectId, projectPath: FIXTURE }

async function write(args: Record<string, unknown>) {
  const result = await handlers["bb_annotate"](args, ctx)
  const text = result?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: result?.isError === true, parsed, text }
}
async function read(args: Record<string, unknown>) {
  let validated: Record<string, unknown>
  try { validated = validateToolArguments(descriptor as any, args) } catch (error) {
    return { isError: true, parsed: null, text: `REFUSAL: ${error instanceof Error ? error.message : String(error)}` }
  }
  const result = await handlers["bb_annotations"](validated, ctx)
  const text = result?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: result?.isError === true, parsed, text }
}

const findings: Array<{ id: string; subject: string; observed: unknown; verdict: string }> = []
const results: Array<{ id: string; subject: string; ok: boolean; note?: string }> = []
function record(id: string, subject: string, ok: boolean, note?: string) {
  results.push({ id, subject, ok, note })
  if (!ok) console.log(`  FINDING [${id}] ${subject}${note ? ` — ${note}` : ""}`)
}
function finding(id: string, subject: string, observed: unknown, verdict: string) {
  findings.push({ id, subject, observed, verdict })
  console.log(`  FINDING [${id}] ${subject} — ${verdict}`)
}
const names = (a: any) => (a.parsed?.annotations ?? []).map((r: any) => r.symbol_name)

await (indexProjectParallel as any)(projectId, FIXTURE, {})

// ── S1: a body at the declared 2000-char bound round-trips ─────────────────
{
  const body = "x".repeat(2000)
  const w = await write({ symbol: "S1Symbol", body, toolIdentity: "sweep" })
  const r = await read({ symbol: "S1Symbol" })
  record("S1", "a 2000-char body round-trips at the read door", w.parsed?.stored === true && r.parsed?.annotations?.[0]?.body === body && r.parsed?.annotations?.[0]?.body?.length === 2000, `${r.parsed?.annotations?.[0]?.body?.length}`)
}

// ── S2: astral glyphs survive both doors ───────────────────────────────────
{
  const body = "😀😀😀 astral"
  const w = await write({ symbol: "S2Symbol", body, toolIdentity: "sweep" })
  const r = await read({ symbol: "S2Symbol" })
  record("S2", "astral glyphs survive write and read byte-identically", w.parsed?.stored === true && r.parsed?.annotations?.[0]?.body === body, JSON.stringify(r.parsed?.annotations?.[0]?.body))
}

// ── S3: id injectivity survives the read ───────────────────────────────────
{
  await write({ symbol: "S3.Foo", path: "lib/thing.go", body: "dotted", toolIdentity: "sweep" })
  await write({ symbol: "S3_Foo", path: "lib/thing.go", body: "underscored", toolIdentity: "sweep" })
  const dotted = await read({ symbol: "S3.Foo", path: "lib/thing.go" })
  const underscored = await read({ symbol: "S3_Foo", path: "lib/thing.go" })
  const dottedBodies = (dotted.parsed?.annotations ?? []).map((r: any) => r.body)
  const undersBodies = (underscored.parsed?.annotations ?? []).map((r: any) => r.body)
  const ids = new Set([...(dotted.parsed?.annotations ?? []), ...(underscored.parsed?.annotations ?? [])].map((r: any) => r.id))
  record("S3", "Foo.Bar and Foo_Bar are distinct locations with distinct ids and bodies", dottedBodies.includes("dotted") && undersBodies.includes("underscored") && ids.size === 2, JSON.stringify({ dottedBodies, undersBodies, ids: ids.size }))
}

// ── S4: a `human` row keeps its author_class ───────────────────────────────
{
  // Tool writes are always 'agent'; a human note can only be inserted directly,
  // so this is the only way to prove the READ does not relabel it.
  const raw = await BrainDatabase.getRawInstance(projectId as any)
  const now = Date.now()
  raw.prepare("INSERT INTO brain_annotation (id, project_id, symbol_name, symbol_path, author_class, tool_identity, body, time_created, time_updated) VALUES (?, ?, ?, ?, 'human', ?, ?, ?, ?)")
    .run(`sweep-human-${now}`, projectId, "S4Symbol", null, "the-review-team", "a human wrote this", now, now)
  const r = await read({ symbol: "S4Symbol" })
  const row = r.parsed?.annotations?.[0]
  record("S4", "a human note is returned with author_class 'human' intact", row?.author_class === "human" && row?.tool_identity === "the-review-team" && row?.body === "a human wrote this", JSON.stringify(row))
}

// ── S5: a name that is BOTH a simple name and another's qualified name ─────
{
  // `render` is a simple name in the fixture AND the member half of
  // `Widget.render` / `Gadget.render`. The union must not duplicate a row.
  await write({ symbol: "render", body: "as a simple name", toolIdentity: "sweep" })
  await write({ symbol: "Widget.render", body: "as a qualified name", toolIdentity: "sweep" })
  const r = await read({ symbol: "render" })
  const ids = (r.parsed?.annotations ?? []).map((x: any) => x.id)
  const unique = new Set(ids)
  record("S5", "a name that is both a simple and a qualified name returns a UNION with no duplicate rows", ids.length === unique.size && names(r).includes("render") && names(r).includes("Widget.render"), JSON.stringify({ names: names(r), rows: ids.length, unique: unique.size }))
}

// ── S6: aliases compose with filters ───────────────────────────────────────
{
  await write({ symbol: "duplicate", path: "src/alpha.ts", body: "alias compose check", toolIdentity: "sweep" })
  const canonical = await read({ symbol: "duplicate", path: "src/alpha.ts" })
  const viaTarget = await read({ target: "duplicate", path: "src/alpha.ts" })
  const viaQuery = await read({ query: "duplicate", path: "src/alpha.ts", limit: 5 })
  const shape = (a: any) => JSON.stringify({ count: a.parsed?.count, ids: (a.parsed?.annotations ?? []).map((r: any) => r.id) })
  record("S6", "aliases compose with `path` and `limit` identically to the canonical spelling", shape(canonical) === shape(viaTarget) && shape(canonical) === shape(viaQuery), JSON.stringify({ canonical: shape(canonical), target: shape(viaTarget), query: shape(viaQuery) }))
}

// ── S7: SQL / regex metacharacters are literals, not patterns ─────────────
{
  const hostile = "S7'); DROP TABLE brain_annotation; --"
  await write({ symbol: "S7Safe", body: "metachar check", toolIdentity: "sweep" })
  const r = await read({ symbol: hostile })
  const after = await read({ symbol: "S7Safe" })
  record("S7", "a symbol with SQL metacharacters is treated as a literal and does not damage the store", r.isError === false && r.parsed?.count === 0 && after.parsed?.count === 1, JSON.stringify({ hostileCount: r.parsed?.count, storeIntact: after.parsed?.count }))
  // A % / _ in a symbol must not act as a LIKE wildcard.
  await write({ symbol: "S7_Pct", body: "percent literal", toolIdentity: "sweep" })
  const pct = await read({ symbol: "S7%" })
  record("S7b", "a % in a symbol name is a literal, not a wildcard", pct.parsed?.count === 0, JSON.stringify({ count: pct.parsed?.count, names: names(pct) }))
}

// ── S8: limit interacts with a filter — the total is the FILTERED total ───
{
  const all = await read({ limit: 200 })
  const filtered = await read({ path: "src/alpha.ts", limit: 1 })
  record("S8", "`totalCountIfKnown` under a path filter is the FILTERED total, not the project total", filtered.parsed?.totalCountIfKnown < all.parsed?.totalCountIfKnown && filtered.parsed?.count === 1 && (filtered.parsed?.truncated === (filtered.parsed.totalCountIfKnown > 1)), JSON.stringify({ filtered: filtered.parsed?.totalCountIfKnown, all: all.parsed?.totalCountIfKnown, count: filtered.parsed?.count, truncated: filtered.parsed?.truncated }))
}

// ── S9: interleaved reads do not disturb each other ────────────────────────
{
  const [a, b, c] = await Promise.all([read({ symbol: "S1Symbol" }), read({ path: "src/alpha.ts" }), read({ limit: 200 })])
  // `c` is the PROJECT read: this sweep store holds far fewer than 200 notes, so
  // the honest assertion is that it returned its OWN complete set (count ===
  // total, untruncated) — not that it returned a literal 200. Asserting 200 here
  // was MY probe bug, caught by running it.
  record("S9", "concurrent reads each return their own correct answer", a.parsed?.count === 1 && a.parsed?.annotations?.[0]?.symbol_name === "S1Symbol" && (b.parsed?.annotations ?? []).every((r: any) => r.symbol_path === "src/alpha.ts") && c.parsed?.count === c.parsed?.totalCountIfKnown && c.parsed?.truncated === false && c.parsed?.count > 1, JSON.stringify({ a: a.parsed?.count, b: b.parsed?.count, c: c.parsed?.count, cTotal: c.parsed?.totalCountIfKnown }))
}

// ── S10: a blank note cannot exist, so the read never returns one ─────────
{
  const blank = await write({ symbol: "S10Symbol", body: "   ", toolIdentity: "sweep" })
  const r = await read({ symbol: "S10Symbol" })
  record("S10", "a whitespace-only body is refused at the write, so the read never yields a blank note", blank.isError === true && r.parsed?.count === 0, JSON.stringify({ writeRefused: blank.isError, readCount: r.parsed?.count }))
}

// ── S11: NFC vs NFD spellings are distinct locations ──────────────────────
{
  const nfc = "caf\u00e9Symbol"      // é precomposed
  const nfd = "cafe\u0301Symbol"     // e + combining acute
  await write({ symbol: nfc, body: "NFC spelling", toolIdentity: "sweep" })
  const rNfc = await read({ symbol: nfc })
  const rNfd = await read({ symbol: nfd })
  record("S11", "NFC and NFD spellings are DISTINCT locations and each finds only its own note", rNfc.parsed?.count === 1 && rNfd.parsed?.count === 0, JSON.stringify({ nfc: rNfc.parsed?.count, nfd: rNfd.parsed?.count, nfcBody: rNfc.parsed?.annotations?.[0]?.body }))
  // Recording the behaviour rather than judging it: a caller who normalises its
  // input differently from the writer gets a miss. That is a REAL usability
  // property worth stating even though it is not a correctness defect.
  if (rNfc.parsed?.count === 1 && rNfd.parsed?.count === 0) {
    finding("S11", "unicode normalisation is not applied to symbol spellings", { nfc: "found", nfd: "missed" }, "OBSERVATION, not a defect: the store keys the literal spelling, so a caller must normalise its own input. Filed as a known property; changing it would make the write door's own 'recorded verbatim' contract false.")
  }
}

// ── S12: the answer is valid, stable JSON ─────────────────────────────────
{
  const a = await read({ limit: 200 })
  const b = await read({ limit: 200 })
  record("S12", "the answer is valid JSON and stable across two identical reads", a.parsed !== null && JSON.stringify(a.parsed) === JSON.stringify(b.parsed), "shape differs")
}

// ── S13: the payload stays inside the declared byte budget ────────────────
{
  const big = await read({ limit: 200 })
  const bytes = Buffer.byteLength(big.text, "utf8")
  record("S13", "a 200-row answer stays inside the shared payload budget", bytes < 256 * 1024, `${bytes} bytes`)
}

const passed = results.filter((r) => r.ok).length
const failed = results.filter((r) => !r.ok)
const summary = {
  schemaVersion: 1,
  tool: "bb_annotations",
  sweep: "owner's independent sweep (§0.4)",
  generatedAt: new Date().toISOString(),
  checks: results.length,
  passed,
  failed: failed.length,
  findingsCount: findings.length,
  findings,
  results,
  verdict: failed.length === 0 ? "CLEAN — no new defect" : "FINDINGS RECORDED",
}
mkdirSync(join(LANE, "results"), { recursive: true })
writeFileSync(join(LANE, "results", "SWEEP.json"), JSON.stringify(summary, null, 2) + "\n")
console.log(`\nSWEEP: ${passed}/${results.length} checks passed, ${failed.length} finding(s)`)
if (findings.length) console.log(`SWEEP: ${findings.length} recorded observation(s), all non-defects`)
if (failed.length) process.exitCode = 1
