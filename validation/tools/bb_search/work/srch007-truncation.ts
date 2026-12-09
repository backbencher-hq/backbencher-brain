// SRCH-007: prove (or close) the INVESTIGATE row — symbol mode hardcodes
// `truncated:false` (handler.ts:333 pre-fix). That is only a false promise if
// ASTEngine.findSymbol caps its array. This probe compares, for the same symbol
// names, the engine's own returned match count against the row count the index
// holds for that name: if the engine capped, engine < index every time it hits
// the cap.
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_search/work/srch007-truncation.ts <projectDir>
import path from "node:path"
import { fileURLToPath } from "node:url"
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")
const projectDir = process.argv[2] ?? "<corpus-root>/SampleApp"
const { getProjectId } = await import("../../../../src/cli/index")
const { ASTEngine } = await import("../../../../src/ast/engine")
const { BrainDatabase } = await import("../../../../src/brain/database")
const pid = getProjectId(projectDir) as any
const raw = await BrainDatabase.getRawInstance(pid as any, { readonly: true })
const names = ["title", "path", "d", "fill", "description"]
const rows: any[] = []
for (const name of names) {
  const indexCount = (raw.prepare("SELECT COUNT(*) c FROM brain_symbol WHERE project_id=? AND name=?").get(pid, name) as any).c
  const found: any = await ASTEngine.findSymbol(pid, name)
  rows.push({ name, indexCount, engineCount: found.matches.length, equal: indexCount === found.matches.length })
}
console.log(JSON.stringify({ projectDir, pid, rows, verdict: rows.every(r => r.equal) ? "NO-CAP" : "CAPPED" }, null, 2))
process.exit(rows.every(r => r.equal) ? 0 : 1)
