// Fresh authoritative census for the precision audit, from THIS tree's engine.
process.env.BB_NO_AUTO_REFRESH = "1"
import { writeFileSync } from "node:fs"
import { detectOrphans } from "../../../../src/intelligence/patterns/orphans"
import { BrainDatabase } from "../../../../src/brain/database"
const [projectId, outPath, budgetArg] = process.argv.slice(2)
if (!projectId || !outPath) { console.error("usage: audit-census.mts <projectId> <out.json> [timeBudgetMs]"); process.exit(2) }
const t0 = Date.now()
const rep = await detectOrphans(projectId as any, {
  minConfidence: 0,
  maxResults: 100000,
  timeBudgetMs: budgetArg === undefined ? 0 : Number(budgetArg),
})
const ms = Date.now() - t0
const payload = {
  generatedAt: new Date().toISOString(),
  wallMs: ms,
  findings: rep.findings.map((f: any) => ({
    rule: f.rule, file: f.location.file, line: f.location.line,
    symbol: f.location.symbol ?? null, confidence: f.confidence, loc: f.linesOfCode ?? 0,
    description: f.description,
    evidence: (f.evidence ?? []).map((e: any) => `${e.kind}::${e.description}`),
  })),
  summary: rep.summary,
}
writeFileSync(outPath, JSON.stringify(payload, null, 1))
console.log("wall", ms, "census", rep.summary.total, "-> ", outPath)
BrainDatabase.closeAll()
