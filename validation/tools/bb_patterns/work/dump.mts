process.env.BB_NO_AUTO_REFRESH = "1"
import { writeFileSync } from "node:fs"
const modPath = process.argv[3] ?? "<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans"
const { detectOrphans } = await import(modPath)
const rep = await detectOrphans(process.argv[2] as any, { minConfidence: 0, maxResults: 100000 })
const payload = {
  findings: rep.findings.map((f: any) => ({
    rule: f.rule, file: f.location.file, line: f.location.line, symbol: f.location.symbol ?? null,
    confidence: f.confidence, loc: f.linesOfCode, description: f.description, remediation: f.remediation,
    evidence: f.evidence.map((e: any) => `${e.kind}::${e.description}`), limitations: f.limitations,
  })),
  summary: {
    total: rep.summary.total, byRule: rep.summary.byRule,
    scannedSymbols: rep.summary.scannedSymbols, scannedFiles: rep.summary.scannedFiles,
    truncated: rep.summary.truncated, candidatesTotal: rep.summary.candidatesTotal,
    candidatesByRule: rep.summary.candidatesByRule,
    candidatesAverageConfidence: rep.summary.candidatesAverageConfidence,
    suppressedByReason: (rep.summary as any).suppressedByReason ?? null,
    unverifiedUsageEdges: (rep.summary as any).unverifiedUsageEdges ?? null,
    importResolution: (rep.summary as any).importResolution ?? null,
  },
}
writeFileSync(process.argv[4], JSON.stringify(payload, null, 1))
console.log("written", process.argv[4])
