// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the second-sweep gate for bb_visualize's THREE DECLARED
// NUMBERS. It asserts the reconciliation identity the engine PUBLISHES
// (`total = scopeMatches - noiseRemoved`) actually holds, and that the three
// numbers relate as documented, on scopes where a filter AND a bound both bite.
// WHY IT IS SHAPED THIS WAY — the tool's failure mode is an artifact that LOOKS
// complete. `totalNodesAvailable`, `originalNodes` and `returnedNodes` are three
// different quantities, and a page that silently drops nodes reads identically to
// a page with nothing to drop. So every case here is measured where the numbers
// can disagree: a kind filter (changes the scope), a noise pattern (changes what
// the projection can draw), and maxNodes (changes what is returned). The identity
// is taken from the payload's OWN stated rule rather than re-derived here, so a
// doc drift and a computation drift are both caught.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_visualize/sweep2/recon-*.json
// CONTRACTS IT MUST NOT BREAK — read-only.
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const PROJECT_ID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const CORPUS = "<corpus-root>/bettercap"
const OUT = "validation/tools/bb_visualize/sweep2/recon-gate.json"

const load1 = () => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0])
const h = ((await import(path.join(ROOT, "src/mcp/tool-handlers"))) as any).createToolHandlers()
const ctx = { projectId: PROJECT_ID, projectPath: CORPUS }

const rows: any[] = []
const fails: string[] = []
const check = (label: string, ok: boolean, detail: string) => {
  if (!ok) fails.push(`${label} — ${detail}`)
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : " — " + detail}`)
}

const cases: Array<[string, any]> = [
  ["file, no filter", { scope: "file", target: "session/session.go", format: "json" }],
  ["file, kind filter", { scope: "file", target: "session/session.go", symbolKinds: ["function"], format: "json" }],
  ["file, node bound", { scope: "file", target: "session/session.go", maxNodes: 10, format: "json" }],
  ["file, kind + bound", { scope: "file", target: "session/session.go", symbolKinds: ["function"], maxNodes: 2, format: "json" }],
  ["module, bound", { scope: "module", target: "session", maxNodes: 5, format: "json" }],
  ["project, noise segment", { scope: "project", excludePatterns: ["modules"], maxNodes: 50, format: "json" }],
  ["project, overlapping excl", { scope: "project", excludePatterns: ["modules", "session"], maxNodes: 50, format: "json" }],
]

for (const [label, args] of cases) {
  const res = await h.bb_visualize(args, ctx)
  const j = JSON.parse(String(res.content[0].text))
  const s = j.summary
  const rec = s.page?.totalReconciliation ?? {}
  const delivered = (j.data.nodes ?? []).length
  rows.push({
    case: label, args,
    totalNodesAvailable: s.totalNodesAvailable, originalNodes: s.originalNodes,
    returnedNodes: s.returnedNodes, deliveredNodes: delivered,
    truncated: s.truncated, totalReconciliation: rec, excluded: j.data.excluded,
  })
  // 1. The published identity must hold.
  check(`recon: ${label} — total === scopeMatches - noiseRemoved`,
    typeof rec.scopeMatches === "number" && typeof rec.noiseRemoved === "number" && rec.scopeMatches - rec.noiseRemoved === s.totalNodesAvailable,
    `scopeMatches=${rec.scopeMatches} noiseRemoved=${rec.noiseRemoved} total=${s.totalNodesAvailable}`)
  // 2. The declared returned count must equal the rows actually delivered.
  check(`recon: ${label} — returnedNodes equals the nodes delivered`,
    s.returnedNodes === delivered, `declared=${s.returnedNodes} delivered=${delivered}`)
  // 3. returned <= original <= total. A page cannot exceed what reached the
  //    projection, and the projection cannot exceed the scope.
  check(`recon: ${label} — returned <= original <= total`,
    s.returnedNodes <= s.originalNodes && s.originalNodes <= s.totalNodesAvailable,
    `returned=${s.returnedNodes} original=${s.originalNodes} total=${s.totalNodesAvailable}`)
  // 4. A TOTAL SMALLER THAN ITS OWN PAGE IS SELF-CONTRADICTORY (VIZ-014). The
  //    page cannot exceed the set it is a page OF, so this must hold even when an
  //    exclusion overlaps the population.
  check(`recon: ${label} — totalNodesAvailable >= the nodes delivered`,
    s.totalNodesAvailable >= delivered,
    `total=${s.totalNodesAvailable} but delivered=${delivered} — a page larger than the total it declares`)
  // 5. A short page must DECLARE itself truncated, so it cannot read as complete.
  if (s.returnedNodes < s.totalNodesAvailable) {
    check(`recon: ${label} — a short page declares truncation`, s.truncated === true, `returned=${s.returnedNodes} < total=${s.totalNodesAvailable} but truncated=${s.truncated}`)
  }
}

// The battery must not be satisfiable only on cases where nothing bites.
const biting = rows.filter((r) => r.truncated === true || r.totalNodesAvailable === 0 || (r.excluded?.symbols ?? 0) > 0)
check("recon: the battery exercised cases where a bound or filter actually bit", biting.length > 0, `biting cases=${biting.length}`)

writeFileSync(OUT, JSON.stringify({ schemaVersion: 1, tool: "bb_visualize", corpus: CORPUS, projectId: PROJECT_ID, generatedAt: new Date().toISOString(), rows, failures: fails, load1: load1(), verdict: fails.length === 0 ? "GREEN" : "RED" }, null, 2))
console.log(`\n${fails.length === 0 ? "GREEN" : "RED"} (${fails.length} failure(s))`)
process.exit(fails.length === 0 ? 0 : 1)
