// The parameter matrix: EVERY documented parameter, exercised through the real
// handler, with its effect or its named refusal recorded. This is the evidence
// an agent needs that the option surface is what the descriptor says it is.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"

const root = mkdtempSync(path.join(tmpdir(), "bb-params-"))
mkdirSync(path.join(root, "src"), { recursive: true })
const N = 30
for (let i = 0; i < N; i++) writeFileSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})
const h: any = createToolHandlers().bb_health
const ctx = { projectPath: root, projectId: pid }
const text = (r: any) => r.content.map((c: any) => c.text).join("\n")
const run = async (args: any) => { const r = await h(args, ctx); return { isError: r.isError === true, text: text(r), healthy: (r as any).healthy, healthStatus: (r as any).healthStatus } }

const results: any[] = []
const record = (args: any, r: any, extra: any = {}) => results.push({ args, isError: r.isError, healthStatus: r.healthStatus, ...extra })

// ── each parameter, its documented effect, and where to see it ─────────────
{
  const r = await run({ verbose: true })
  record({ verbose: true }, r, { hasLanguages: /^languages:/m.test(r.text), hasSearchable: /^searchable by language:/m.test(r.text), hasSyntaxList: /^syntax-error files:/m.test(r.text) })
}
{
  const r = await run({ history: true, limit: 5 })
  let parsed: any = null; try { parsed = JSON.parse(r.text) } catch {}
  record({ history: true, limit: 5 }, r, { isJson: !!parsed, keys: parsed ? Object.keys(parsed).sort() : null })
}
{
  const r = await run({ limit: 5 })
  record({ limit: 5 }, r, { refused: r.isError, namesRule: /limit is the analysis-history page size/.test(r.text) })
}
{
  const r = await run({ wait: false })
  record({ wait: false }, r, { refused: r.isError, namesRule: /wait only applies to a refresh/.test(r.text) })
}
{
  const r = await run({ sampleSize: 7, freshness: "complete" })
  record({ sampleSize: 7, freshness: "complete" }, r, { refused: r.isError, namesRule: /sampleSize sizes the SAMPLED freshness check/.test(r.text) })
}
{
  const r = await run({ sampleSize: 7 })
  record({ sampleSize: 7 }, r, { freshnessLine: r.text.split("\n").find((l: string) => l.startsWith("freshness:"))?.slice(0, 110) })
}
{
  const r = await run({ freshness: "complete" })
  record({ freshness: "complete" }, r, { completeness: r.text.split("\n").find((l: string) => l.startsWith("freshness:"))?.slice(0, 110), hasInterval: /95% CI/.test(r.text) })
}
{
  const r = await run({ integrity: true })
  record({ integrity: true }, r, { hasIntegrity: /^integrity:/m.test(r.text), statusResolved: r.healthStatus !== "undetermined" })
}
{
  const r = await run({ includeAnalysisRuns: true })
  record({ includeAnalysisRuns: true }, r, { hasAnalysisLine: /analysis/i.test(r.text) })
}
{
  const r = await run({ paths: ["src/f000.ts"] })
  record({ paths: ["src/f000.ts"] }, r, { hasPathsBlock: /src\/f000\.ts/.test(r.text), noProjectDrift: /^files=30 /m.test(r.text) })
}
{
  const r = await run({ checkUnindexed: true })
  record({ checkUnindexed: true }, r, { hasUnindexedLine: /^unindexed:/m.test(r.text) })
}
// ── refusals that must be named, never silently ignored ───────────────────
for (const bad of [{ paths: [] }, { paths: ["a.ts","a.ts"] }, { paths: ["   "] }, { paths: "../escape.ts" }, { sampleSize: 0 }, { history: true, limit: 0 }, { wait: true }]) {
  const r = await run(bad)
  record(bad, r, { refused: r.isError, firstLine: r.text.split("\n")[0].slice(0, 100) })
}
// ── the default call ──────────────────────────────────────────────────────
{
  const r = await run({})
  record({}, r, { healthStatus: r.healthStatus, healthy: r.healthy, isDefaultUndetermined: r.healthStatus === "undetermined" && r.healthy === null })
}

writeFileSync(path.join(process.cwd(), "validation/tools/bb_health/evidence/hlth-param-matrix.json"), JSON.stringify(results, null, 1))
rmSync(path.dirname(BrainDatabase.getDbPath(pid as any)), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
