// Fingerprint the PRE-FIX engine (HEAD's orphans.ts, copied verbatim) so a "behaviour
// is unchanged" claim is a byte comparison and not a reading of the diff.
process.env.BB_NO_AUTO_REFRESH = "1"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs"
import path from "node:path"
const projectId = process.argv[2]
const ENGINE_SRC = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/work/prefix/orphans-prefix.ts"
// Import it through the real module graph by shadowing the module's own relative
// imports: the pre-fix file imports ../../brain/database etc. relative to ITS location,
// so place the copy at the same depth as the original.
const TARGET = "<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans-prefix-probe.ts"
if (existsSync(TARGET)) rmSync(TARGET)
copyFileSync(ENGINE_SRC, TARGET)
try {
  const { detectOrphans } = await import(TARGET + `?v=${Date.now()}`)
  const rep = await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 100000 })
  const payload = {
    findings: rep.findings.map((f: any) => ({
      rule: f.rule, file: f.location.file, line: f.location.line, symbol: f.location.symbol ?? null,
      confidence: f.confidence, loc: f.linesOfCode, description: f.description,
      remediation: f.remediation,
      evidence: f.evidence.map((e: any) => `${e.kind}::${e.description}`),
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
  console.log("findings:", rep.findings.length, "census:", rep.summary.candidatesTotal)
} finally {
  try { rmSync(TARGET) } catch {}
}
