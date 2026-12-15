// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the behavioural gate for every bb_analyze mode. It builds
//   a real fixture, indexes it, and calls each of the SEVEN surviving modes
//   through the SAME validate -> handler path the MCP door uses, asserting the
//   fields that mode exists to produce plus the refusals the contract declares.
//
//   FOUR MODES WERE RETIRED BY ANLZ-016 (callers/callees/trace/impact). This gate
//   used to drive all eleven, so after the cut twenty-five of its checks asserted
//   answers from modes that now correctly REFUSE — the gate failed for two days
//   while its committed evidence still read `verified 84/84`. The plan's own
//   words: "a gate that can never pass stops being read."
//
//   THE CUT IS NOW ASSERTED IN THE OTHER DIRECTION, which is the part that keeps
//   this gate honest after the fix: a retired mode must be REFUSED (not silently
//   absent), the refusal must NAME the sibling door that answers the question,
//   and the refused mode must not appear in the descriptor's mode list. Deleting
//   the four arms without that would trade a stale gate for a weaker one.
//
// WHICH TOOL IT SERVES — bb_analyze (read, requiresIndex, 7 modes).
// WHY IT IS SHAPED THIS WAY — the previous gate called every mode with
//   {mode, target:"alpha"} and scored a NEGATIVE as "output does not contain
//   'Error:'". Five modes refuse `target` outright, so their refusal text
//   ("irrelevant options: target") passed the negative and five of eleven
//   "verified" modes were never exercised. Every check here asserts the ANSWER
//   (a field only that mode can produce), not the absence of a string, so a
//   missing dispatch path or an unexpected refusal turns the row red.
// WHERE ITS EVIDENCE LIVES — validation/m13/results/an1.json; fixture and
//   data dir are temporary and removed at the end.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_analyze/{descriptor,
//   handler,contract}.ts, src/mcp/tool-validation.ts.
// CONTRACTS IT MUST NOT BREAK — a green run must mean: all 7 surviving modes
//   answer with their own fields, every refusal is isError, every success
//   carries the freshness envelope, and every RETIRED mode is refused BY NAME
//   with a pointer to the sibling that owns its question.
// ─────────────────────────────────────────────────────────────────────────────

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../src/cli/index"
import { indexProjectParallel } from "../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../src/brain/database"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../src/mcp/tool-registry"
import { validateToolArguments } from "../../src/mcp/tool-validation"
import { createToolHandlers } from "../../src/mcp/tool-handlers"
import { ANALYZE_MODES, RETIRED_MODES } from "../../src/mcp/tools/bb_analyze/contract"
import { Harness } from "./harness"

const harness = new Harness({
  issue: "M13.51",
  code: "An1",
  tool: "bb_analyze",
  title: "bb_analyze: all 7 surviving modes answer with their own fields, every declared refusal refuses, and every retired mode is refused by name",
  layers: ["unit"],
  decisions: {
    perMode: "each mode is asked for an argument IT accepts and must return a field only that mode produces",
    refusals: "refusals are asserted as isError:true plus a message that names the rule",
    retired: "modes ANLZ-016 removed are asserted REFUSED and pointed at the sibling door, not merely absent",
  },
  limitations: [
    "Synthetic fixture; the reference-index latency leg lives in validation/tools/bb_analyze/LATENCY.json.",
    "`test_quality` excludes files whose bodies never parsed, so a fixture with an empty/zero-metric file can report 0 files; the fixture below is written to avoid that (see the file-count floor).",
  ],
})

// Tool-local data dir: never the shared workspace index.
if (!process.env.BB_DATA_DIR) process.env.BB_DATA_DIR = mkdtempSync(path.join(tmpdir(), "bb-analyze-an1-data-"))
process.env.BB_NO_AUTO_REFRESH = "1"

const root = mkdtempSync(path.join(tmpdir(), "bb-analyze-an1-"))

// ACCESS PATH ONLY: the graph family now answers with ONE bounded envelope
// ({ summary, data }, summary first). This flattens the declared envelope back
// to the legacy flat view so every assertion in this gate keeps its identical
// pre-envelope predicate — no check is added, removed or relaxed.
const flattenEnvelope = (payload: any): any =>
  payload && typeof payload === "object" && "summary" in payload && "data" in payload
    ? { ...payload.data, ...payload.summary, summary: payload.summary, data: payload.data }
    : payload


const descriptor = PUBLIC_TOOL_DESCRIPTORS.find((tool) => tool.name === "bb_analyze")!
const handler = createToolHandlers()["bb_analyze"]
const projectId = getProjectId(root)

function write(rel: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), content)
}
write("src/leaf.ts", "export function leaf(): number { return 1 }\n")
write("src/mid.ts", "import { leaf } from './leaf'\nexport function mid(): number { return leaf() }\nexport class Box { open(): number { return mid() } }\n")
write("src/top.ts", "import { mid } from './mid'\nexport function top(): number { return mid() }\n")
write("src/util/format.ts", "export function formatName(v: string): string { return v.trim() }\n")
write("src/util/deep/extra.ts", "export function extra(): number { return 2 }\n")
write("test/unit/mid.test.ts", "import { mid } from '../../src/mid'\ntest('mid', () => { expect(mid()).toBe(1) })\n")
write("spec/top.spec.ts", "import { top } from '../src/top'\ntest('top', () => { try { expect(top()).toBe(1) } catch (e) { throw e } })\n")

await indexProjectParallel(projectId, root, {})

type Call = { isError: boolean; text: string; json: any }
async function call(args: Record<string, unknown>): Promise<Call> {
  try {
    const validated = validateToolArguments(descriptor, args)
    const res = await handler(validated, { projectPath: root, projectId })
    const text = res.content.map((item) => item.text).join("\n")
    let json: any = null
    try { json = flattenEnvelope(JSON.parse(text)) } catch { json = null }
    return { isError: res.isError === true, text, json }
  } catch (error: any) {
    return { isError: true, text: `threw: ${error?.message ?? String(error)}`, json: null }
  }
}

async function expectRefusal(label: string, args: Record<string, unknown>, mustMention: string): Promise<void> {
  const r = await call(args)
  harness.negative(`${label} is refused`, r.isError, r.text.slice(0, 120))
  harness.negative(`${label} names the rule (${mustMention})`, r.text.includes(mustMention), r.text.slice(0, 160))
}

// ── every SURVIVING mode, with arguments THAT MODE accepts, asserting its own fields ──
// ANLZ-016 retired callers/callees/trace/impact; the four arms that drove them are
// replaced by the retirement block below, which asserts they REFUSE.
const modes: Array<[string, Record<string, unknown>, (json: any) => boolean]> = [
  ["dependencies", { mode: "dependencies", filePath: "src" }, (j) => j?.summary?.scope === "src" && j.summary.returned >= 1 && j.summary.totalFiles >= j.summary.returned],
  ["stats", { mode: "stats" }, (j) => j?.files >= 5 && Array.isArray(j.languages) && typeof j.callEdges === "number"],
  ["complexity", { mode: "complexity", target: "src" }, (j) => j?.scopeMatch === "directory-prefix" && j.breakdownReturned === j.breakdown.length && typeof j.breakdownTruncated === "boolean"],
  ["test_mapping", { mode: "test_mapping" }, (j) => j?.summary?.productionSymbols >= 1 && j.summary.returned === j.entries.length],
  ["test_gaps", { mode: "test_gaps" }, (j) => j?.summary?.productionSymbols >= 1 && j.summary.returned === j.gaps.length],
  ["test_impact", { mode: "test_impact", target: "leaf" }, (j) => j?.found === true && !!j.summary && typeof j.summary.timeBudgetMs === "number" && j.summary.returned === (j.directTests.length + j.indirectTests.length)],
  ["test_quality", { mode: "test_quality" }, (j) => Array.isArray(j?.files) && j.summary.returned === j.files.length && j.summary.totalFiles >= j.summary.returned],
]

for (const [mode, args, predicate] of modes) {
  const r = await call(args)
  harness.check(`${mode}: is not an error`, r.isError === false, r.text.slice(0, 140))
  harness.check(`${mode}: JSON answer`, r.json !== null, r.text.slice(0, 120))
  // A refusal text can never satisfy the per-mode field predicate — that is the
  // property the previous gate lacked.
  harness.check(`${mode}: returns the fields it exists to return`, !!r.json && predicate(r.json), JSON.stringify(r.json)?.slice(0, 200) ?? "noJSON")
  harness.check(`${mode}: carries the freshness envelope`, !!r.json?.freshness && typeof r.json.freshness.mode === "string", JSON.stringify(r.json?.freshness)?.slice(0, 120) ?? "none")
}

// ── THE RETIREMENT BLOCK (ANLZ-016) ───────────────────────────────────────
// The four cut modes are asserted in the direction that survives the cut: each
// must be REFUSED, must NAME the sibling door that owns its question, and must
// NOT appear in the descriptor's mode list. Without this the gate would be
// weaker than before the fix — it would simply have stopped looking.
const RETIRED_SIBLING: Record<string, string> = {
  callers: "bb_graph",
  callees: "bb_graph",
  trace: "bb_graph",
  impact: "bb_impact",
}
for (const [mode, sibling] of Object.entries(RETIRED_SIBLING)) {
  // `target` is the argument each of these modes took; passing it proves the
  // RETIREMENT answers, not an argument-validation refusal that happens to fire
  // first and would let a wrongly-resurrected mode look identical here.
  const r = await call({ mode, target: "mid" })
  harness.check(`retired mode "${mode}" is still refused`, r.isError === true, r.text.slice(0, 140))
  harness.check(`retired mode "${mode}" names its sibling door (${sibling})`, r.text.includes(sibling), r.text.slice(0, 200))
  // The refusal must be a TEACHING message: it names the sibling door itself, not
  // an internal tracker id. Asserting the id here would pin campaign bookkeeping
  // into text the caller reads.
  harness.check(`retired mode "${mode}" refusal names the sibling door itself`, r.text.includes(sibling) && /not a mode of this tool/.test(r.text), r.text.slice(0, 160))
  harness.check(`retired mode "${mode}" is absent from the descriptor's mode list`, !descriptor.modes.includes(mode), JSON.stringify(descriptor.modes))
}
// The two lists must not overlap — a mode in both would pass both arms above and
// mean nothing, which is the vacuity this whole block exists to prevent.
harness.check(
  "ANALYZE_MODES and RETIRED_MODES are disjoint",
  ANALYZE_MODES.every((m) => !Object.prototype.hasOwnProperty.call(RETIRED_MODES, m)),
  `live=${ANALYZE_MODES.join(",")} retired=${Object.keys(RETIRED_MODES).join(",")}`,
)

// The terminal "requires mode" line must be unreachable: validation refuses the
// call before the handler's dispatch fallback can answer it.
const noMode = await call({})
harness.negative("missing mode refused by validation, not by the dispatch fallback", noMode.isError && /missing required option: mode/.test(noMode.text), noMode.text.slice(0, 120))

// ── the declared refusals ──────────────────────────────────────────────────
await expectRefusal("unknown option", { mode: "stats", verbose: true }, "unknown or irrelevant options")
await expectRefusal("unknown mode", { mode: "coupling" }, "mode must be one of")
await expectRefusal("blank mode", { mode: "" }, "mode must be one of")
await expectRefusal("limit: 0", { mode: "dependencies", limit: 0 }, "limit must be at least 1")
await expectRefusal("limit over the collection ceiling", { mode: "dependencies", limit: 2001 }, "limit must be between 1 and 2000")
await expectRefusal("limit on a mode it does not bound", { mode: "stats", limit: 5 }, "limit does not apply to this mode")
await expectRefusal("target on a mode that has no target", { mode: "stats", target: "mid" }, "irrelevant options: target")
// ANLZ-016 removed `maxDepth` and `file` with the four modes that took them.
// Asserting they are REFUSED (rather than silently accepted) is the surviving
// half of the old "every non-mode parameter is refused" contract.
await expectRefusal("retired parameter maxDepth is refused", { mode: "test_impact", target: "leaf", maxDepth: 2 }, "irrelevant options")
await expectRefusal("retired parameter file is refused", { mode: "test_impact", target: "leaf", file: "src/leaf.ts" }, "irrelevant options")
await expectRefusal("complexity refuses a symbol name", { mode: "complexity", target: "mid" }, "no indexed file matches")
await expectRefusal("negative limit", { mode: "dependencies", limit: -1 }, "non-negative")
await expectRefusal("fractional limit", { mode: "dependencies", limit: 2.5 }, "whole number")

// ── aliases resolve to the same answer ────────────────────────────────────
// The surviving target-taking mode is `test_impact`; `complexity` takes a path,
// so the alias leg must use the symbol mode or it would compare two unrelated
// refusals and pass vacuously.
const viaTarget = await call({ mode: "test_impact", target: "leaf" })
const viaAlias = await call({ mode: "test_impact", symbol: "leaf" })
harness.check("alias symbol= is accepted and identical", viaAlias.isError === false && viaAlias.text === viaTarget.text, viaAlias.text.slice(0, 100))

// ── registry agreement ────────────────────────────────────────────────────
harness.check(`descriptor lists ${ANALYZE_MODES.length} modes`, descriptor.modes.length === ANALYZE_MODES.length, `${descriptor.modes.length} vs ${ANALYZE_MODES.length}`)
for (const mode of ANALYZE_MODES) harness.check(`descriptor registers mode ${mode}`, descriptor.modes.includes(mode), "missing")

rmSync(root, { recursive: true, force: true })
try { rmSync(path.dirname(BrainDatabase.getDbPath(projectId)), { recursive: true, force: true }) } catch {}
harness.emit()
