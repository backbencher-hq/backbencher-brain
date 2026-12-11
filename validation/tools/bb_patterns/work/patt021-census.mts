// PATT-021: dump the FULL orphan census (not a page) with names and files, so a
// random sample can be drawn from the real population rather than from the page.
//
// Why the engine directly and not the handler: the handler caps the page at 500 and
// the whole point of this measurement is that the prior lane sampled from a PAGE.
process.env.BB_NO_AUTO_REFRESH = "1"
import { writeFileSync } from "node:fs"
import { detectOrphans } from "../../../../src/intelligence/patterns/orphans"

const OUT = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/work/patt021"
const PROJECT = process.argv[2] ?? "4c7590f1cba319aac298a50453c0ec440f2dc857"

const t0 = performance.now()
const report: any = await detectOrphans(PROJECT as any, {
  rules: ["orphaned_function", "orphaned_class", "orphaned_file"],
  maxResults: 1_000_000, // no page bound: we want the census
  minConfidence: 0,
  includeTests: false,
  timeBudgetMs: 0,
})
const ms = performance.now() - t0

const all = report.findings.map((f: any) => ({
  rule: f.rule,
  sym: f.location.symbol ?? null,
  file: f.location.file,
  line: f.location.line,
  conf: f.confidence,
  loc: f.linesOfCode,
}))
writeFileSync(`${OUT}/census-full.json`, JSON.stringify({
  project: PROJECT,
  ms: Math.round(ms),
  census: report.summary.candidatesTotal,
  scannedSymbols: report.summary.scannedSymbols,
  scannedFiles: report.summary.scannedFiles,
  candidatesByRule: report.summary.candidatesByRule,
  suppressions: report.summary.suppressions ?? null,
  usage: report.summary.usage ?? null,
  callResolution: report.summary.callResolution ?? null,
  findings: all,
}, null, 1))

console.log("ms:", Math.round(ms), "census:", report.summary.candidatesTotal, "rows:", all.length)
console.log("by rule:", JSON.stringify(report.summary.candidatesByRule))
