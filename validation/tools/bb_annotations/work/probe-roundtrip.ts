// validation/tools/bb_annotations/work/probe-roundtrip.ts
//
// EXPLORATORY probe for the bb_annotations deep lane (owner anns1). It does not
// assert; it MEASURES and prints, so a defect is found before a gate is written
// against it. Every call goes through the real handler pair:
//   bb_annotate (write door) -> store -> bb_annotations (read door)
// so a field the read side loses is lost between two REAL components, not
// between a probe and its own reimplementation.
//
// Run: BB_DATA_DIR=<ws> npx tsx validation/tools/bb_annotations/work/probe-roundtrip.ts
import { mkdirSync, rmSync, writeFileSync, symlinkSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const LANE = join(ROOT, "validation", "tools", "bb_annotations")
const DATA_DIR = join(LANE, "bbdata-deep")
const FIXTURE = join(LANE, "fixtures", "deep")
rmSync(DATA_DIR, { recursive: true, force: true })
mkdirSync(DATA_DIR, { recursive: true })
process.env.BB_DATA_DIR = DATA_DIR
process.env.BB_NO_AUTO_REFRESH = "1"

const { getProjectId } = await import(join(ROOT, "src", "util", "project-id.ts"))
const { indexProjectParallel } = await import(join(ROOT, "src", "ast", "parallel-indexer.ts"))
const { createToolHandlers } = await import(join(ROOT, "src", "mcp", "tool-handlers.ts"))
const { validateToolArguments } = await import(join(ROOT, "src", "mcp", "tool-validation.ts"))
const { descriptor } = await import(join(ROOT, "src", "mcp", "tools", "bb_annotations", "descriptor.ts"))

const handlers = createToolHandlers() as Record<string, (args: any, ctx: any) => Promise<any>>
const projectId = getProjectId(FIXTURE)
const ctx = { projectId, projectPath: FIXTURE }

async function raw(tool: string, args: Record<string, unknown>) {
  const result = await handlers[tool](args, ctx)
  const text = result?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: result?.isError === true, parsed, text }
}
/** Call through the MCP argument validation, exactly as the server door does. */
async function door(args: Record<string, unknown>) {
  let validated: Record<string, unknown>
  try {
    validated = validateToolArguments(descriptor as any, args)
  } catch (error) {
    return { isError: true, parsed: null, text: `VALIDATION REFUSAL: ${error instanceof Error ? error.message : String(error)}` }
  }
  return raw("bb_annotations", validated as Record<string, unknown>)
}

function show(label: string, value: unknown) {
  console.log(`\n### ${label}\n${JSON.stringify(value, null, 2)}`)
}

console.log(`== indexing ${FIXTURE}`)
await (indexProjectParallel as any)(projectId, FIXTURE, {})
console.log(`projectId=${projectId}`)

// ── 1. ROUND-TRIP FIDELITY: every field of a written note survives ───────────
const BODY = "line-one with **markdown** and ](/x) plus unicode 😀 and <tag>\nsecond\tline"
const TOOL = "roundtrip-probe(v1)"
const written = await raw("bb_annotate", { symbol: "Widget.render", path: "src/gamma.ts", body: BODY, toolIdentity: TOOL })
show("WRITE reply", written.parsed ?? written.text)

const readOne = await door({ symbol: "Widget.render", path: "src/gamma.ts" })
show("READ by qualified name + path", readOne.parsed ?? readOne.text)

// Compare field by field against what was written.
const writtenRow = written.parsed?.annotation
const readRow = readOne.parsed?.annotations?.[0]
const FIELD_COMPARE = ["id", "symbol_name", "symbol_path", "author_class", "tool_identity", "body", "time_created", "time_updated"]
const fieldDiff: Record<string, unknown> = {}
for (const field of FIELD_COMPARE) {
  const a = writtenRow?.[field]
  const b = readRow?.[field]
  fieldDiff[field] = a === b ? "SAME" : { written: a, read: b }
}
show("FIELD-BY-FIELD round trip (written vs read)", fieldDiff)
show("read row KEYS (what the read door actually publishes)", readRow === undefined ? "NO ROW" : Object.keys(readRow))

// ── 2. BOTH NAME FORMS, both directions ─────────────────────────────────────
await raw("bb_annotate", { symbol: "Widget.render", body: "note written under the QUALIFIED name", toolIdentity: "probe-q" })
await raw("bb_annotate", { symbol: "Gadget.render", body: "note written under the OTHER qualified name", toolIdentity: "probe-q2" })
const bySimple = await door({ symbol: "render" })
const byQualified = await door({ symbol: "Widget.render" })
const namesOf = (a: any) => (a.parsed?.annotations ?? []).map((r: any) => r.symbol_name).sort()
show("read by SIMPLE name 'render' — symbol_names seen", namesOf(bySimple))
show("read by QUALIFIED name 'Widget.render' — symbol_names seen", namesOf(byQualified))
show("both spellings same row set?", JSON.stringify(namesOf(bySimple)) === JSON.stringify(namesOf(byQualified)))

// ── 3. NAME-LEVEL note (no path) ────────────────────────────────────────────
await raw("bb_annotate", { symbol: "buildThing", body: "NAME-LEVEL note about buildThing", toolIdentity: "probe-namelevel" })
const nameLevelBySymbol = await door({ symbol: "buildThing" })
const nameLevelByPath = await door({ path: "src/alpha.ts" })
const nameLevelByPathWide = await door({ path: "src/alpha.ts", includeNameLevel: true })
show("name-level note found by symbol", (nameLevelBySymbol.parsed?.annotations ?? []).map((r: any) => [r.symbol_name, r.symbol_path]))
show("path-only read WITHOUT includeNameLevel", (nameLevelByPath.parsed?.annotations ?? []).map((r: any) => [r.symbol_name, r.symbol_path]))
show("path-only read WITH includeNameLevel", (nameLevelByPathWide.parsed?.annotations ?? []).map((r: any) => [r.symbol_name, r.symbol_path]))

// ── 4. BOUND HONESTY: more notes than the limit ─────────────────────────────
const subjects = ["Widget", "Widget.render", "Widget.layout", "buildThing", "duplicate", "Gadget", "Gadget.render", "Container", "Container.run", "ONLY_ALPHA", "ONLY_BETA", "ONLY_GAMMA", "ComputeTotal", "AccountService", "OnlyGo", "compute_total", "ONLY_RUST", "ONLY_PYTHON"]
for (const s of subjects) await raw("bb_annotate", { symbol: s, body: `bulk note for ${s}`, toolIdentity: "probe-bulk" })
const totals = await door({ limit: 200 })
show("project-wide at limit 200 — count/total/truncated", { count: totals.parsed?.count, total: totals.parsed?.totalCountIfKnown, truncated: totals.parsed?.truncated, reason: totals.parsed?.truncationReason })
const pages: any[] = []
for (const limit of [1, 2, 3, 5, 10, 50, 199, 200]) {
  const page = await door({ limit })
  pages.push({ limit, count: page.parsed?.count, total: page.parsed?.totalCountIfKnown, truncated: page.parsed?.truncated, reason: page.parsed?.truncationReason, names: page.parsed?.annotations?.map((r: any) => r.symbol_name) })
}
show("page sizes vs declarations", pages)
show("DISTINCT row ids across pages (no duplicate/omission on ordering)", pages.map((p) => p.count))

// ── 5. PATH RESOLUTION: three spellings must address ONE note ───────────────
const spellings = ["src/alpha.ts", "./src/alpha.ts", join(FIXTURE, "src", "alpha.ts")]
for (const spelling of spellings) {
  const answer = await door({ symbol: "duplicate", path: spelling })
  show(`path spelling ${JSON.stringify(spelling)}`, { echoed: answer.parsed?.path, count: answer.parsed?.count, names: answer.parsed?.annotations?.map((r: any) => [r.symbol_name, r.symbol_path]) })
}

// ── 6. PATH SAFETY: traversal, absolute-outside, unindexed, symlink out ─────
const escapeTargets = [
  { label: "traversal", path: "../../../../etc/passwd" },
  { label: "traversal-inside", path: "src/../../etc/hosts" },
  { label: "absolute-outside", path: "/etc/passwd" },
  { label: "not-in-index", path: "src/does-not-exist.ts" },
]
for (const target of escapeTargets) {
  const answer = await door({ path: target.path })
  show(`ESCAPE ${target.label} ${JSON.stringify(target.path)}`, { isError: answer.isError, echoed: answer.parsed?.path, count: answer.parsed?.count, declaredAbsent: answer.parsed?.declaredAbsent, absenceNote: answer.parsed?.absenceNote })
}

// A symlink INSIDE the fixture that points OUT of the project.
const linkName = "src/escape-link.ts"
const linkPath = join(FIXTURE, linkName)
try {
  symlinkSync("/etc/hostname", linkPath)
  const answer = await door({ path: linkName })
  show("ESCAPE symlink pointing out of the project", { isError: answer.isError, echoed: answer.parsed?.path, count: answer.parsed?.count, absenceNote: answer.parsed?.absenceNote })
} finally {
  try { rmSync(linkPath) } catch {}
}

// ── 7. EVERY PARAMETER, its effect or its named refusal ────────────────────
const matrix: Array<[string, Record<string, unknown>]> = [
  ["alias target", { target: "Widget.render" }],
  ["alias query", { query: "Widget.render" }],
  ["alias conflict", { symbol: "Widget.render", target: "duplicate" }],
  ["unknown option", { bogus: 1 }],
  ["mode (tool has none)", { mode: "all" }],
  ["limit below min", { limit: 0 }],
  ["limit above max", { limit: 201 }],
  ["limit fractional", { limit: 1.5 }],
  ["limit null", { limit: null }],
  ["includeNameLevel alone (no path)", { includeNameLevel: true }],
  ["includeNameLevel wrong type", { includeNameLevel: "yes" }],
  ["symbol wrong type", { symbol: 5 }],
  ["path wrong type", { path: 5 }],
  ["symbol empty string", { symbol: "   " }],
  ["path empty string", { path: "   " }],
  ["nothing at all", {}],
]
for (const [label, args] of matrix) {
  const answer = await door(args)
  const summary = answer.isError
    ? { refused: true, message: String(answer.parsed?.content?.[0]?.text ?? answer.text).slice(0, 180) }
    : { refused: false, count: answer.parsed?.count, total: answer.parsed?.totalCountIfKnown, symbol: answer.parsed?.symbol, path: answer.parsed?.path, nameLevelIncluded: answer.parsed?.nameLevelIncluded, symbolIndexed: answer.parsed?.symbolIndexed }
  show(`PARAM ${label}`, summary)
}

// ── 8. FRESHNESS / STALENESS declaration on the read ───────────────────────
show("READ answer top-level KEYS (does it declare freshness?)", Object.keys(totals.parsed ?? {}))

console.log("\n== done")
