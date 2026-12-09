// Fingerprint every finding + summary counter of detectOrphans, so a rewrite can be
// proved behaviour-preserving rather than argued to be. Same shape as the corpus probe
// the engine's own header cites.
process.env.BB_NO_AUTO_REFRESH = "1"
import { createHash } from "node:crypto"
const projectId = process.argv[2]
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const t0 = performance.now()
const rep = await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 100000 })
const ms = performance.now() - t0
const payload = {
  findings: rep.findings.map((f) => ({
    rule: f.rule, file: f.location.file, line: f.location.line, symbol: f.location.symbol ?? null,
    confidence: f.confidence, loc: f.linesOfCode, description: f.description,
    remediation: f.remediation,
    evidence: f.evidence.map((e) => `${e.kind}::${e.description}`),
    limitations: f.limitations,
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
const json = JSON.stringify(payload)
console.log("sha256:", createHash("sha256").update(json).digest("hex"))
console.log("findings:", rep.findings.length, "census:", rep.summary.candidatesTotal, "ms:", ms.toFixed(0))
console.log("bytes:", json.length)
