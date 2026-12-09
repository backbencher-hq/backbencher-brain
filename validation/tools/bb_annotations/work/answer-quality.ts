// validation/tools/bb_annotations/work/answer-quality.ts
//
// ANSWER QUALITY, measured with a DENOMINATOR (§2.13 rule). The question this
// answers is not "does the tool answer" — the gate covers that — but "is the
// NOTE SET the caller gets the RIGHT SET", measured against ground truth that
// was computed WITHOUT the handler.
//
// Method: build a store whose intended answer for each query is known by
// construction. Ground truth is a pure function of the query and the written
// fixture (which note belongs where), never a re-run of the handler's own SQL.
// Measured per query: precision (rows returned that belong), recall (rows that
// belong that were returned), and whether the declared bounds agreed.
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_annotations/work/answer-quality.ts
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const LANE = join(ROOT, "validation", "tools", "bb_annotations")
const DATA_DIR = join(LANE, "bbdata-quality")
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

async function write(args: Record<string, unknown>) {
  const result = await handlers["bb_annotate"](args, ctx)
  const text = result?.content?.[0]?.text ?? ""
  const parsed = JSON.parse(text)
  if (parsed?.stored !== true) throw new Error(`write failed: ${text.slice(0, 200)}`)
  return parsed
}
async function read(args: Record<string, unknown>) {
  const validated = validateToolArguments(descriptor as any, args)
  const result = await handlers["bb_annotations"](validated, ctx)
  return JSON.parse(result?.content?.[0]?.text ?? "{}")
}

await (indexProjectParallel as any)(projectId, FIXTURE, {})

// ── BUILD THE STORE FROM A DECLARATION, so ground truth is by construction ──
// Each entry is a note we intend to exist. The tuple is the LOCATION.
interface Note { symbol: string; path: string | null; body: string; tool: string }
const INTENDED: Note[] = []
function intend(symbol: string, path: string | null, body: string, tool = "quality"): Note {
  const note = { symbol, path, body, tool }
  INTENDED.push(note)
  return note
}
// A realistic spread: name-level and file-scoped notes, two name forms, a name
// declared in two files, members and their owner, and all four languages.
intend("Widget.render", "src/gamma.ts", "render note in gamma")
intend("render", null, "NAME-LEVEL note about render")
intend("Widget.layout", "src/alpha.ts", "layout note in alpha")
intend("buildThing", null, "NAME-LEVEL note about buildThing")
intend("duplicate", "src/alpha.ts", "duplicate note in ALPHA")
intend("duplicate", "src/beta.ts", "duplicate note in BETA")
intend("Gadget.render", null, "NAME-LEVEL note about Gadget.render")
intend("ComputeTotal", "lib/thing.go", "go note")
intend("compute_total", "lib/util.py", "python note")
intend("compute_total", "lib/thing.rs", "rust note")
intend("ONLY_ALPHA", "src/alpha.ts", "only-alpha note")

for (const note of INTENDED) {
  await write({ symbol: note.symbol, ...(note.path === null ? {} : { path: note.path }), body: note.body, toolIdentity: note.tool })
}

// ── GROUND TRUTH, derived from the DECLARATION (not from the tool) ──────────
// The tool's documented semantics: a symbol request matches a note whose
// symbol_name is any indexed name form of the requested symbol. On this fixture
// the name forms are known by construction: `X.y` is a member whose simple name
// is `y`, and `y` is the simple name of every `X.y`.
function nameForms(symbol: string): string[] {
  const forms = new Set<string>([symbol])
  // A member spelling `Class.member` also resolves to `member`.
  const dot = symbol.lastIndexOf(".")
  if (dot > 0) forms.add(symbol.slice(dot + 1))
  // A simple name also resolves to every `Class.member` with that member — this
  // is the union the tool documents. Derived from the DECLARATION, so it cannot
  // agree with the handler by sharing its query.
  for (const note of INTENDED) {
    const noteDot = note.symbol.lastIndexOf(".")
    if (noteDot > 0 && note.symbol.slice(noteDot + 1) === symbol) forms.add(note.symbol)
  }
  return [...forms]
}
function intendedForSymbol(symbol: string): Note[] {
  const forms = new Set(nameForms(symbol))
  return INTENDED.filter((note) => forms.has(note.symbol))
}
function intendedForPath(path: string, includeNameLevel: boolean): Note[] {
  return INTENDED.filter((note) => (note.path === path) || (includeNameLevel && note.path === null))
}
function intendedForSymbolPath(symbol: string, path: string): Note[] {
  const forms = new Set(nameForms(symbol))
  return INTENDED.filter((note) => forms.has(note.symbol) && (note.path === path || note.path === null))
}
function intendedAll(): Note[] { return INTENDED }

/** Compare a returned page against the intended set, by location identity. */
function score(intended: Note[], got: any[]) {
  const key = (symbol: string, path: string | null) => `${symbol}\u0000${path ?? ""}`
  const want = new Set(intended.map((note) => key(note.symbol, note.path)))
  const have = new Set(got.map((row: any) => key(row.symbol_name, row.symbol_path)))
  const truePositives = [...have].filter((k) => want.has(k)).length
  const falsePositives = [...have].filter((k) => !want.has(k))
  const falseNegatives = [...want].filter((k) => !have.has(k))
  return {
    precision: have.size === 0 ? 1 : truePositives / have.size,
    recall: want.size === 0 ? 1 : truePositives / want.size,
    truePositives,
    falsePositives,
    falseNegatives,
    want: want.size,
    got: have.size,
  }
}

const queries: Array<{ label: string; args: Record<string, unknown>; intended: Note[] }> = [
  { label: "symbol: qualified Widget.render", args: { symbol: "Widget.render" }, intended: intendedForSymbol("Widget.render") },
  { label: "symbol: simple render", args: { symbol: "render" }, intended: intendedForSymbol("render") },
  { label: "symbol: member Container.run (unannotated)", args: { symbol: "Container.run" }, intended: intendedForSymbol("Container.run") },
  { label: "symbol+path: duplicate in alpha", args: { symbol: "duplicate", path: "src/alpha.ts" }, intended: intendedForSymbolPath("duplicate", "src/alpha.ts") },
  { label: "symbol+path: duplicate in beta", args: { symbol: "duplicate", path: "src/beta.ts" }, intended: intendedForSymbolPath("duplicate", "src/beta.ts") },
  { label: "path only: src/alpha.ts (scoped)", args: { path: "src/alpha.ts" }, intended: intendedForPath("src/alpha.ts", false) },
  { label: "path only: src/alpha.ts (widened)", args: { path: "src/alpha.ts", includeNameLevel: true }, intended: intendedForPath("src/alpha.ts", true) },
  { label: "path only: src/gamma.ts (scoped)", args: { path: "src/gamma.ts" }, intended: intendedForPath("src/gamma.ts", false) },
  { label: "symbol: Go ComputeTotal", args: { symbol: "ComputeTotal" }, intended: intendedForSymbol("ComputeTotal") },
  { label: "symbol: Python/Rust compute_total (2 files, one name)", args: { symbol: "compute_total" }, intended: intendedForSymbol("compute_total") },
  { label: "project-wide (limit 200)", args: { limit: 200 }, intended: intendedAll() },
  { label: "absent symbol (negative control)", args: { symbol: "NothingLikeThisExists" }, intended: [] },
]

const perQuery: any[] = []
let totalWant = 0, totalGot = 0, totalTP = 0, totalFP = 0, totalFN = 0
for (const query of queries) {
  const answer = await read(query.args)
  const got = answer.annotations ?? []
  const s = score(query.intended, got)
  // The declared bound must agree with what was returned, or the set measured
  // above is a page misread as the whole answer.
  const boundHonest = answer.count === got.length && answer.totalCountIfKnown >= answer.count && answer.truncated === (answer.totalCountIfKnown > answer.count)
  const exact = JSON.stringify([...query.intended.map((n) => `${n.symbol}@${n.path ?? ""}`)].sort()) === JSON.stringify(got.map((r: any) => `${r.symbol_name}@${r.symbol_path ?? ""}`).sort())
  perQuery.push({ ...query.args, label: query.label, intended: s.want, returned: s.got, precision: s.precision, recall: s.recall, exactSetMatch: exact, boundHonest, falsePositives: s.falsePositives, falseNegatives: s.falseNegatives, declared: { count: answer.count, total: answer.totalCountIfKnown, truncated: answer.truncated } })
  totalWant += s.want; totalGot += s.got; totalTP += s.truePositives; totalFP += s.falsePositives.length; totalFN += s.falseNegatives.length
}

const aggregate = {
  queries: queries.length,
  precision: totalGot === 0 ? 1 : totalTP / totalGot,
  recall: totalWant === 0 ? 1 : totalTP / totalWant,
  truePositives: totalTP,
  falsePositives: totalFP,
  falseNegatives: totalFN,
  rowsIntended: totalWant,
  rowsReturned: totalGot,
  exactSetMatches: perQuery.filter((q) => q.exactSetMatch).length,
  boundHonest: perQuery.filter((q) => q.boundHonest).length,
}

// ── ORDERING: newest first, deterministic tiebreak, no row lost or repeated ──
const pageA = (await read({ limit: 200 })).annotations ?? []
const pageB = (await read({ limit: 200 })).annotations ?? []
const ordering = {
  identicalAcrossReads: JSON.stringify(pageA.map((r: any) => r.id)) === JSON.stringify(pageB.map((r: any) => r.id)),
  newestFirst: pageA.every((row: any, index: number) => index === 0 || pageA[index - 1].time_updated >= row.time_updated),
  noDuplicates: new Set(pageA.map((r: any) => r.id)).size === pageA.length,
  idsTiebreakWithinTimestamp: (() => {
    for (let i = 1; i < pageA.length; i++) {
      if (pageA[i - 1].time_updated === pageA[i].time_updated && pageA[i - 1].id > pageA[i].id) return false
    }
    return true
  })(),
}

console.log(`\n== ORDERING\n${JSON.stringify(ordering, null, 2)}`)
console.log(`\n== PER QUERY`)
for (const q of perQuery) {
  console.log(`${q.exactSetMatch ? "EXACT " : "DIFF  "} ${q.label}: intended ${q.intended}, returned ${q.returned}, P=${q.precision.toFixed(2)} R=${q.recall.toFixed(2)} boundHonest=${q.boundHonest}${q.falseNegatives.length || q.falsePositives.length ? ` FP=${JSON.stringify(q.falsePositives)} FN=${JSON.stringify(q.falseNegatives)}` : ""}`)
}
console.log(`\n== AGGREGATE\n${JSON.stringify(aggregate, null, 2)}`)

const evidence = {
  schemaVersion: 1,
  tool: "bb_annotations",
  measurement: "answer quality with a denominator (precision/recall vs a declared ground truth)",
  generatedAt: new Date().toISOString(),
  fixture: FIXTURE,
  projectId,
  method: "The intended note set is computed from the WRITTEN DECLARATION, never by re-running the handler's query; scoring compares location identity (symbol_name, symbol_path).",
  aggregate,
  ordering,
  perQuery,
  status: aggregate.falsePositives === 0 && aggregate.falseNegatives === 0 && aggregate.boundHonest === aggregate.queries && Object.values(ordering).every(Boolean) ? "verified" : "failed",
}
mkdirSync(join(LANE, "results"), { recursive: true })
const out = join(LANE, "results", "ANSWER-QUALITY.json")
writeFileSync(out, JSON.stringify(evidence, null, 2) + "\n")
console.log(`\nwrote ${out}\nstatus=${evidence.status}`)
if (evidence.status !== "verified") process.exitCode = 1
