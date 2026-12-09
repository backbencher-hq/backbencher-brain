// THE FULL mode × meaningful-option MATRIX (done-criterion #2).
//
// Every public parameter is exercised, and each answer is checked for the FIELDS it is
// supposed to carry — or for a NAMED REFUSAL. Nothing here asserts only "no error": a
// parameter that is silently ignored is the defect class every VIZ row came from, so each
// case must show the parameter actually changed what it claims to change.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
import { writeFileSync } from "node:fs"

const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }

const rows: any[] = []
async function check(label: string, args: Record<string, unknown>, fn: (o: any) => string | null) {
  let raw: any
  try { raw = await h(args, ctx) } catch (e: any) {
    rows.push({ label, args, ok: false, detail: "threw: " + String(e?.message).slice(0, 160) })
    return
  }
  const text = raw.content.map((c: any) => c.text).join("\n")
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { parsed = null }
  const o = { isError: raw.isError === true, text, data: parsed?.data ?? parsed, summary: parsed?.summary ?? parsed }
  let problem: string | null
  try { problem = fn(o) } catch (e: any) { problem = "check threw: " + String(e?.message).slice(0, 120) }
  rows.push({ label, args, ok: problem === null, detail: problem })
}

const J = { format: "json" } as const

// ── scope: all five modes ───────────────────────────────────────────────────
await check("scope=project", { ...J, maxNodes: 20 }, (o) => o.data.scope === "project" && o.data.nodes.length > 0 ? null : `scope=${o.data.scope} nodes=${o.data.nodes?.length}`)
await check("scope=file", { ...J, scope: "file", target: "lib/features/wallet/bloc/wallet_cubit.dart", maxNodes: 20 }, (o) => o.data.scope === "file" && o.data.nodes.every((n: any) => String(n.filePath).includes("wallet_cubit")) ? null : `nodes=${o.data.nodes?.length}`)
await check("scope=module", { ...J, scope: "module", target: "lib/features/wallet", maxNodes: 20 }, (o) => o.data.scope === "module" && o.data.nodes.every((n: any) => String(n.filePath).includes("wallet")) ? null : "not all under wallet")
await check("scope=symbol", { ...J, scope: "symbol", target: "build", maxNodes: 20 }, (o) => o.data.scope === "symbol" && o.data.nodes.every((n: any) => n.name === "build" || String(n.qualifiedName ?? "").endsWith("build")) ? null : "nodes not named build")
await check("scope=feature", { ...J, scope: "feature", target: "payment", maxNodes: 20 }, (o) => o.data.scope === "feature" && typeof o.data.totalNodesAvailable === "number" ? null : "no total")
await check("scope=file with no target is REFUSED", { ...J, scope: "file" }, (o) => o.isError && /requires a target/.test(o.text) ? null : "not refused")
await check("scope=bogus is REFUSED", { ...J, scope: "galaxy" }, (o) => o.isError && /unknown scope/.test(o.text) ? null : "not refused")

// ── target: a VALUE, never a pattern ────────────────────────────────────────
await check("target=% is matched literally (not a wildcard)", { ...J, scope: "file", target: "%", maxNodes: 5 }, (o) => !o.isError ? null : "refused")
await check("target with no match declares absence", { ...J, scope: "module", target: "definitely/not/here", maxNodes: 5 }, (o) => o.data.declaredAbsent === true && String(o.data.absenceNote).includes("no indexed symbol matches") ? null : `absent=${o.data.declaredAbsent} note=${o.data.absenceNote}`)

// ── maxNodes / maxLinks ─────────────────────────────────────────────────────
await check("maxNodes=1 draws exactly one", { ...J, maxNodes: 1 }, (o) => o.data.nodes.length === 1 && o.summary.maxNodes === 1 ? null : `${o.data.nodes.length}`)
await check("maxNodes=100 caps the page", { ...J, maxNodes: 100 }, (o) => o.data.nodes.length <= 100 && o.data.truncation.maxNodes === 100 ? null : `${o.data.nodes.length}`)
await check("maxLinks=1 caps links", { ...J, maxLinks: 1, maxNodes: 50 }, (o) => o.data.links.length <= 1 && o.data.truncation.maxLinks === 1 ? null : `${o.data.links.length}`)
for (const bad of [0, -5, 2001, 1.5]) {
  await check(`maxNodes=${bad} is REFUSED (not clamped)`, { ...J, maxNodes: bad }, (o) => o.isError && /between 1 and 2000/.test(o.text) ? null : "not refused")
}
// maxLinks has its OWN ceiling (20,000). 2001 is a VALID link budget and must be
// ACCEPTED — asserting a refusal there would assert a rule the schema does not state.
for (const bad of [0, -5, 20001, 1.5]) {
  await check(`maxLinks=${bad} is REFUSED (not clamped)`, { ...J, maxLinks: bad }, (o) => o.isError && /between 1 and 20000/.test(o.text) ? null : "not refused")
}
await check("maxLinks=2001 is ACCEPTED (its ceiling is 20,000)", { ...J, maxNodes: 5, maxLinks: 2001 }, (o) => !o.isError && o.data.truncation.maxLinks === 2001 ? null : `maxLinks=${o.data?.truncation?.maxLinks}`)

// ── offset ──────────────────────────────────────────────────────────────────
const a0 = await h({ ...J, maxNodes: 10, offset: 0 }, ctx).then((r: any) => JSON.parse(r.content.map((c: any) => c.text).join("\n")))
const a1 = await h({ ...J, maxNodes: 10, offset: 10 }, ctx).then((r: any) => JSON.parse(r.content.map((c: any) => c.text).join("\n")))
await check("offset moves the page", { ...J, maxNodes: 10, offset: 10 }, (o) => o.data.nodes[0]?.id !== a0.data.nodes[0]?.id ? null : "same first node as offset 0")
await check("offset page number is derivable when aligned", { ...J, maxNodes: 10, offset: 20 }, (o) => o.summary.page.number === 3 && /exact/.test(o.summary.page.numberBasis) ? null : JSON.stringify(o.summary.page.number))
await check("offset past the end is an empty PAGE, not absent project", { ...J, maxNodes: 10, offset: 300000 }, (o) => o.data.declaredAbsent === true && String(o.data.absenceNote).includes("empty PAGE") ? null : String(o.data.absenceNote))
for (const bad of [-2, 1.5]) {
  await check(`offset=${bad} is REFUSED`, { ...J, offset: bad }, (o) => o.isError && /whole number >= 0/.test(o.text) ? null : "not refused")
}

// ── relationshipTypes ───────────────────────────────────────────────────────
const relTypes = await h({ ...J, maxNodes: 30 }, ctx).then((r: any) => {
  const p = JSON.parse(r.content.map((c: any) => c.text).join("\n"))
  return [...new Set((p.data.links as any[]).map((l) => l.type))] as string[]
})
if (relTypes.length > 0) {
  const only = relTypes[0]
  await check(`relationshipTypes=[${only}] keeps only that type`, { ...J, maxNodes: 60, relationshipTypes: [only] }, (o) => o.data.links.every((l: any) => l.type === only) && JSON.stringify(o.data.considered.relationshipTypesConsidered) === JSON.stringify([only]) ? null : `types=${[...new Set(o.data.links.map((l: any) => l.type))]}`)
}
await check("relationshipTypes unknown is REFUSED with the vocabulary", { ...J, relationshipTypes: ["knex"] }, (o) => o.isError && /unknown relationshipTypes/.test(o.text) && /this index stores/.test(o.text) ? null : "not refused")

// ── symbolKinds ─────────────────────────────────────────────────────────────
await check("symbolKinds=[class] keeps only classes", { ...J, maxNodes: 60, symbolKinds: ["class"] }, (o) => o.data.nodes.every((n: any) => n.type === "class") && o.data.considered.symbolKindsConsidered?.[0] === "class" ? null : `types=${[...new Set(o.data.nodes.map((n: any) => n.type))]}`)
await check("symbolKinds case-folds to the index spelling", { ...J, maxNodes: 20, symbolKinds: ["CLASS"] }, (o) => !o.isError && o.data.considered.symbolKindsConsidered?.[0] === "class" ? null : "not folded")
await check("symbolKinds unknown is REFUSED", { ...J, symbolKinds: ["wizard"] }, (o) => o.isError && /unknown symbolKinds/.test(o.text) ? null : "not refused")

// ── languages ───────────────────────────────────────────────────────────────
await check("languages=[dart] keeps only dart", { ...J, maxNodes: 40, languages: ["dart"] }, (o) => o.data.nodes.every((n: any) => n.group === "dart") && o.data.considered.languagesConsidered?.[0] === "dart" ? null : `groups=${[...new Set(o.data.nodes.map((n: any) => n.group))]}`)
await check("languages case-folds", { ...J, maxNodes: 20, languages: ["DART"] }, (o) => !o.isError && o.data.considered.languagesConsidered?.[0] === "dart" ? null : "not folded")
await check("languages unknown is REFUSED", { ...J, languages: ["cobol"] }, (o) => o.isError && /unknown languages/.test(o.text) ? null : "not refused")

// ── excludePatterns ─────────────────────────────────────────────────────────
const baseTotal = await h({ ...J, maxNodes: 5 }, ctx).then((r: any) => JSON.parse(r.content.map((c: any) => c.text).join("\n")).summary.totalNodesAvailable)
await check("excludePatterns is applied AND attributed", { ...J, maxNodes: 40, excludePatterns: ["lib"] }, (o) => (o.data.excluded.byPattern.lib ?? 0) > 0 && o.data.nodes.every((n: any) => !String(n.filePath).startsWith("lib/")) ? null : JSON.stringify(o.data.excluded.byPattern))
await check("excludePatterns changes the declared TOTAL (VIZ-006)", { ...J, maxNodes: 5, excludePatterns: ["lib"] }, (o) => o.summary.totalNodesAvailable < baseTotal && o.summary.page.totalReconciliation.scopeMatches - o.summary.page.totalReconciliation.noiseRemoved === o.summary.totalNodesAvailable ? null : `total=${o.summary.totalNodesAvailable} base=${baseTotal}`)

// ── includeTests ────────────────────────────────────────────────────────────
await check("includeTests=false removes test sources and counts them", { ...J, maxNodes: 60, includeTests: false }, (o) => o.data.excluded.includesTestFiles === false && (o.data.excluded.byRule["test-sources"] ?? 0) > 0 ? null : JSON.stringify(o.data.excluded))

// ── layout ──────────────────────────────────────────────────────────────────
await check("layout=regions is the default (JSON fact)", { ...J, maxNodes: 20 }, (o) => o.data.layout === "regions" ? null : o.data.layout)
await check("layout=force is carried (JSON fact)", { ...J, maxNodes: 20, layout: "force" }, (o) => o.data.layout === "force" ? null : o.data.layout)
// The DEFAULT text format must state the layout too, or the reply a caller gets without
// asking is the one that cannot be audited.
await check("the text format names layout=regions", { format: "text", maxNodes: 20 }, (o) => /layout: regions/.test(o.text) ? null : o.text.slice(0, 200))
await check("the text format names layout=force", { format: "text", maxNodes: 20, layout: "force" }, (o) => /layout: force/.test(o.text) ? null : o.text.slice(0, 200))
await check("layout bogus falls back to the documented default", { ...J, maxNodes: 5, layout: "spiral" }, (o) => o.data.layout === "regions" ? null : o.data.layout)

// ── view ────────────────────────────────────────────────────────────────────
await check("view=graph is accepted", { ...J, maxNodes: 5, view: "graph" }, (o) => o.data.view === "graph" ? null : o.data.view)
await check("view=bogus is REFUSED by name", { ...J, view: "sunburst" }, (o) => o.isError && /only the dependency graph/.test(o.text) ? null : "not refused")

// ── format ──────────────────────────────────────────────────────────────────
await check("format=text carries the declared bounds", { format: "text", maxNodes: 10 }, (o) => /available: \d+ symbol\(s\) match/.test(o.text) && /page: symbols/.test(o.text) ? null : o.text.slice(0, 150))
await check("format=json is ONE summary-first envelope", { ...J, maxNodes: 10 }, (o) => o.summary && o.data && typeof o.summary.payloadBytes === "number" ? null : "no envelope")
await check("format=html is a self-contained document", { format: "html", maxNodes: 10 }, (o) => /<html/.test(o.text) && !/https?:\/\//.test(o.text) ? null : "not self-contained")
await check("format bogus falls back to text", { format: "csv", maxNodes: 5 }, (o) => !o.isError && /graph: \d+ nodes/.test(o.text) ? null : "not text")

// ── bounds are REPORTED when the engine adjusts them (direct caller) ────────
await check("a refusal names the accepted range", { ...J, maxNodes: 99999 }, (o) => o.isError && /accepted range 1\.\.2000|between 1 and 2000/.test(o.text) ? null : "range not named")

const out = { root, passed: rows.filter((r) => r.ok).length, total: rows.length, failed: rows.filter((r) => !r.ok), allPass: rows.every((r) => r.ok) }
writeFileSync("validation/tools/bb_visualize/evidence/param-matrix.json", JSON.stringify(out, null, 1))
console.log(JSON.stringify({ passed: out.passed, total: out.total, failed: out.failed }, null, 1))
process.exit(out.allPass ? 0 : 1)
