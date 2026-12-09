process.env.BB_NO_AUTO_REFRESH = "1"
import { createHash } from "node:crypto"
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const rep = await detectOrphans(process.argv[2] as any, { minConfidence: 0, maxResults: 100000 })
// Do NOT include the budget block: it is new metadata, not behaviour.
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
const j = JSON.stringify(payload)
console.log("sha256:", createHash("sha256").update(j).digest("hex"))
console.log("findings:", rep.findings.length, "census:", rep.summary.candidatesTotal)
console.log("unverifiedUsageEdges:", JSON.stringify((rep.summary as any).unverifiedUsageEdges?.byReason))
