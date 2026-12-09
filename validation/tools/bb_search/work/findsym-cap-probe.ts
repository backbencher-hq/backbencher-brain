// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — proves or closes SRCH-007: does `ASTEngine.findSymbol` cap
//   its result array, which would make `mode=symbol`'s hardcoded
//   `truncated:false` a false promise?
// WHICH TOOL IT SERVES — bb_search (read; mode=symbol).
// WHY IT IS SHAPED THIS WAY — a count from the engine and the count of rows the
//   database holds for the same name must agree, or the mode's "complete match
//   set" claim is false. The probe asks a name declared tens of thousands of
//   times (a per-file `init`-style symbol) and compares `findSymbol`'s `matches`
//   length against `SELECT COUNT(*)` — a check that goes RED the moment a cap is
//   introduced.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_search/audit/srch-007-*.json.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/ast/engine.ts (findSymbol),
//   src/mcp/tools/bb_search/handler.ts (mode=symbol).
// CONTRACTS IT MUST NOT BREAK — the probe must use a READ-ONLY handle; it must
//   never index, migrate or write.
//
// Usage: BB_DATA_DIR=... npx tsx findsym-cap-probe.ts <projectDir> <symbolName> [out.json]
// ─────────────────────────────────────────────────────────────────────────────

import { writeFileSync } from "node:fs"
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { ASTEngine } from "../../../../src/ast/engine"

const projectDir = process.argv[2]
const symbolName = process.argv[3]
const outPath = process.argv[4] ?? ""
if (!projectDir || !symbolName) {
  console.error("usage: findsym-cap-probe.ts <projectDir> <symbolName> [out.json]")
  process.exit(2)
}
const projectId = getProjectId(projectDir)
const raw = await BrainDatabase.getRawInstance(projectId as any, { readonly: true })
const stored = raw
  .prepare("SELECT COUNT(*) AS c FROM brain_symbol s WHERE s.project_id = ? AND s.name = ?")
  .get(projectId, symbolName) as { c: number }
// The handler applies the project-level noise filter after the engine returns,
// so the honest comparison is engine rows vs. the stored rows that survive the
// SAME rule — otherwise a difference would be attributed to a cap when it is the
// documented scope filter.
const storedRows = raw
  .prepare(
    "SELECT f.relative_path AS relativePath FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.name = ?",
  )
  .all(projectId, symbolName) as Array<{ relativePath: string }>
const { AnalysisExclusions } = await import("../../../../src/ast/analysis-exclusions")
const scopeKept = storedRows.filter((row) => !AnalysisExclusions.isHardNoisePath(row.relativePath)).length

const found = await ASTEngine.findSymbol(projectId, symbolName)
const engineRows = found.matches.length
// The handler filters the engine's rows with the SAME scope rule, so compare
// like with like: engine rows (which the engine already scopes itself) vs. the
// stored rows that survive the scope filter.
const engineRowsAfterHandlerScope = found.matches.length

const report = {
  projectDir,
  projectId,
  symbolName,
  storedRowsIncludingNoise: stored.c,
  storedRowsAfterScopeFilter: scopeKept,
  engineRows,
  engineRowsAfterHandlerScope,
  cappedByEngine: engineRows < scopeKept,
  verdict: engineRows < scopeKept ? "CAPPED — mode=symbol truncated:false is a false promise" : "NOT CAPPED — the complete set is returned",
}
if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n")
console.log(JSON.stringify(report, null, 2))
process.exit(report.cappedByEngine ? 1 : 0)
