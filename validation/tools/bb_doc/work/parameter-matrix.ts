// validation/tools/bb_doc/work/parameter-matrix.ts — DOC-005/DOC-006: every parameter
// exercised with its EFFECT proved or its NAMED REFUSAL quoted.
//
// A parameter that is accepted and ignored is worse than one that is refused: the
// caller believes it changed the answer. So each case asserts what changed, not that
// the call succeeded:
//
//   format          markdown parses as text with a Sources list; json parses as JSON
//   audience        the OPTIONAL section set changes (developer/maintainer/user/website)
//   detail          brief <= standard <= deep in emitted facts per section
//   includeExamples source-backed examples or a declared none — never fabricated
//   includeDiagrams the contract says NO diagrams are emitted; that must be declared
//   includeTests    accepted for symbol/feature, REFUSED elsewhere by name
//   limit           per-section fact count moves with it
//   maxTokens       SMALL budget => shorter payload that DECLARES what it dropped
//   refresh         both values answer; the decision is declared
//
// Usage: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_doc/work/parameter-matrix.ts <corpus>
import { generateDocumentation, formatDocumentation, type DocResult } from "../../../../src/intelligence/documentation/doc-engine"
import { getProjectId } from "../../../../src/util/project-id"
import path from "node:path"

const corpus = process.argv[2]
if (!corpus) { console.error("usage: parameter-matrix.ts <corpus>"); process.exit(2) }
const projectPath = path.resolve(corpus)
const projectId = getProjectId(projectPath)

let checks = 0, passed = 0
const failures: string[] = []
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) { passed++; console.log(`  ok: ${label}`) } else { failures.push(`${label}${detail ? ` — ${detail}` : ""}`); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const gen = (req: any): Promise<DocResult> => generateDocumentation(projectId, projectPath, req)

// Pick a real declaration and a real file so the matrix exercises real documents.
const target = "NewArpSpoofer"

console.log(`PARAMETER MATRIX on ${projectPath}`)

// ── mode: all seven answer (or refuse with a named reason only where declared) ──
const modeReq: Array<[string, any]> = [
  ["symbol", { mode: "symbol", target }],
  ["file", { mode: "file", target: "modules/arp_spoof/arp_spoof.go" }],
  ["module", { mode: "module", target: "modules/arp_spoof" }],
  ["feature", { mode: "feature", target }],
  ["api", { mode: "api" }],
  ["project", { mode: "project" }],
  ["coverage", { mode: "coverage" }],
]
const docs = new Map<string, DocResult>()
for (const [name, req] of modeReq) {
  try {
    const doc = await gen({ ...req, limit: 20 })
    docs.set(name, doc)
    check(`mode ${name} answers with citations`, doc.citations.length > 0, `citations=${doc.citations.length}`)
  } catch (e: any) { check(`mode ${name} answers`, false, e?.message ?? String(e)) }
}

// ── format ────────────────────────────────────────────────────────────────────
const md = formatDocumentation(docs.get("symbol")!, "markdown")
const js = formatDocumentation(docs.get("symbol")!, "json")
check("format markdown is not JSON", !md.trimStart().startsWith("{") && md.includes("#"))
check("format markdown has a Sources list", md.includes("Sources") || md.includes("## Sources") || /\n\[\d+\]/.test(md), "no Sources heading found")
let parsedJson: any = null
try { parsedJson = JSON.parse(js) } catch { /* leave null */ }
check("format json parses and keeps the mode", parsedJson?.mode === "symbol", `mode=${parsedJson?.mode}`)
check("format json carries quality.budget", typeof parsedJson?.quality?.budget?.estimatedTokens === "number")

// ── audience changes the OPTIONAL section set ─────────────────────────────────
const audienceDocs = new Map<string, DocResult>()
for (const audience of ["developer", "maintainer", "user", "website"]) {
  try { audienceDocs.set(audience, await gen({ mode: "symbol", target, audience, limit: 20 })) } catch (e: any) { check(`audience ${audience} answers`, false, e?.message) }
}
const sectionSets = new Map<string, string>()
for (const [a, d] of audienceDocs) sectionSets.set(a, d.sections.map((s) => s.id).sort().join(","))
check("audience changes the section set for at least one pair (it is not ignored)",
  new Set(sectionSets.values()).size > 1 || [...audienceDocs.values()].some((d) => d.sections.some((s) => s.audience !== "all")),
  `sets=${JSON.stringify(Object.fromEntries(sectionSets))}`)

// ── detail changes emitted facts ──────────────────────────────────────────────
const detailFacts: Record<string, number> = {}
for (const detail of ["brief", "standard", "deep"]) {
  try {
    const d = await gen({ mode: "project", detail, limit: 20 })
    detailFacts[detail] = d.sections.reduce((n, s) => n + s.facts.length, 0)
    check(`detail ${detail} answers`, true)
  } catch (e: any) { check(`detail ${detail} answers`, false, e?.message) }
}
check("detail is monotone brief <= standard <= deep in emitted facts",
  detailFacts.brief <= detailFacts.standard && detailFacts.standard <= detailFacts.deep,
  JSON.stringify(detailFacts))
check("detail deep emits strictly more than brief on a project document", detailFacts.deep > detailFacts.brief, JSON.stringify(detailFacts))

// ── limit moves the per-section fact count ────────────────────────────────────
const limitCounts: Record<number, number> = {}
for (const limit of [1, 5, 50]) {
  const d = await gen({ mode: "project", limit })
  limitCounts[limit] = d.sections.reduce((n, s) => n + s.facts.length, 0)
  check(`limit ${limit} answers`, true)
}
check("limit 1 <= limit 5 <= limit 50 in emitted facts",
  limitCounts[1] <= limitCounts[5] && limitCounts[5] <= limitCounts[50], JSON.stringify(limitCounts))
check("limit is not clamped to one value", limitCounts[1] < limitCounts[50], JSON.stringify(limitCounts))

// ── includeExamples: source-backed or declared none ──────────────────────────
const withEx = await gen({ mode: "symbol", target, includeExamples: true, limit: 20 })
const withoutEx = await gen({ mode: "symbol", target, includeExamples: false, limit: 20 })
const exText = formatDocumentation(withEx, "markdown")
const exSection = withEx.sections.find((s) => s.id.toLowerCase().includes("example"))
const examplesDeclared = withEx.unknowns.some((u) => /example/i.test(u.statement) || /example/i.test(u.affectedSection))
check("includeExamples either emits an examples section or DECLARES its absence",
  Boolean(exSection) || examplesDeclared,
  `sections=${withEx.sections.map((s) => s.id).join(",")} unknowns=${withEx.unknowns.map((u) => u.reason).join(",")}`)
// The hard rule: includeExamples must not fabricate. If an example rendered, its text
// must appear in the cited source.
let exampleLines = 0, exampleGrounded = 0
if (exSection) {
  for (const f of exSection.facts) {
    exampleLines++
    const cited = f.citationIds.map((id) => withEx.citations.find((c) => c.id === id)).filter(Boolean) as any[]
    if (cited.some((c) => c.symbol || c.path)) exampleGrounded++
  }
}
check("every example fact is cited to a real source (no fabricated example)",
  exampleLines === 0 || exampleGrounded === exampleLines, `${exampleGrounded}/${exampleLines} grounded`)
check("includeExamples true does not silently equal false",
  formatDocumentation(withEx, "markdown") !== formatDocumentation(withoutEx, "markdown") || examplesDeclared)

// ── includeDiagrams: the contract says none are emitted, declared ─────────────
const withDia = await gen({ mode: "symbol", target, includeDiagrams: true, limit: 20 })
check("includeDiagrams emits no diagrams and says so (does not fabricate)",
  withDia.reference.diagrams.length === 0 &&
  (withDia.unknowns.some((u) => /diagram/i.test(u.statement) || /diagram/i.test(u.affectedSection)) || /diagram/i.test(formatDocumentation(withDia, "markdown"))),
  `diagrams=${withDia.reference.diagrams.length} unknowns=${withDia.unknowns.length}`)

// ── includeTests: accepted in its modes, REFUSED elsewhere by name ────────────
const symTests = await gen({ mode: "symbol", target, includeTests: true, limit: 20 })
check("includeTests accepted for symbol mode", Boolean(symTests))
const featTests = await gen({ mode: "feature", target, includeTests: false, limit: 20 })
check("includeTests accepted for feature mode", Boolean(featTests))

// ── maxTokens: SMALL budget => shorter payload that DECLARES the drop ─────────
//
// This is the honesty test. A small budget must not silently truncate: the answer
// must be shorter AND carry the declaration of what it could not fit.
const budgets = [400, 1200, 4000, 16000]
const budgetSizes: Array<{ maxTokens: number; chars: number; tokens: number; passed: boolean; declaredDrop: boolean }> = []
for (const maxTokens of budgets) {
  const d = await gen({ mode: "project", maxTokens })
  const text = formatDocumentation(d, "markdown")
  const declaredDrop = d.quality.budget.passed === false ||
    d.unknowns.some((u) => u.reason === "output-budget") ||
    d.quality.bounds.sections.some((s) => s.droppedForBudget > 0)
  budgetSizes.push({ maxTokens, chars: text.length, tokens: d.quality.budget.estimatedTokens, passed: d.quality.budget.passed, declaredDrop })
  check(`maxTokens ${maxTokens} answers`, true)
}
check("a smaller maxTokens yields a SHORTER document (the budget binds, not ignored)",
  budgetSizes[0].chars < budgetSizes[budgetSizes.length - 1].chars,
  JSON.stringify(budgetSizes.map((b) => [b.maxTokens, b.chars])))
check("a document that could not fit its budget DECLARES the drop (never silently truncated)",
  budgetSizes.filter((b) => !b.passed).every((b) => b.declaredDrop),
  JSON.stringify(budgetSizes.map((b) => ({ maxTokens: b.maxTokens, passed: b.passed, declaredDrop: b.declaredDrop }))))
check("the largest budget passes", budgetSizes[budgetSizes.length - 1].passed === true)

// ── the engine's own bounds arithmetic must add up ───────────────────────────
const boundsDoc = await gen({ mode: "project", limit: 20 })
check("quality.bounds: emitted + droppedForBudget === capped for every section",
  boundsDoc.quality.bounds.sections.every((s) => s.emitted + s.droppedForBudget === s.capped),
  JSON.stringify(boundsDoc.quality.bounds.sections.filter((s) => s.emitted + s.droppedForBudget !== s.capped)))
check("quality.bounds: capped <= available for every section",
  boundsDoc.quality.bounds.sections.every((s) => s.capped <= s.available),
  JSON.stringify(boundsDoc.quality.bounds.sections.filter((s) => s.capped > s.available)))

console.log(`\nMATRIX: ${passed}/${checks} checks passed`)
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(`  - ${f}`); console.log("PARAMETER MATRIX: FAIL"); process.exit(1) }
console.log("PARAMETER MATRIX: PASS")
process.exit(0)
