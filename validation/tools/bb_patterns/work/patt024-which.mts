// Which clearing channel actually clears the type-annotation case?
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const BASE = path.join(ROOT, "validation/tools/bb_patterns/work/p024w-fix")
const DATA = path.join(ROOT, "validation/tools/bb_patterns/work/p024w-data")
rmSync(BASE, { recursive: true, force: true }); rmSync(DATA, { recursive: true, force: true })
mkdirSync(path.join(BASE, "src"), { recursive: true }); mkdirSync(DATA, { recursive: true })
writeFileSync(path.join(BASE, "src/target.ts"), "export function lonelyFeature() {\n  return 'x'\n}\n")
writeFileSync(path.join(BASE, "src/consumer.ts"), "type Alias = typeof lonelyFeature\nexport function unrelated() {\n  return 1\n}\n")
writeFileSync(path.join(BASE, "package.json"), JSON.stringify({ name: "w", version: "1.0.0" }))
process.env.BB_DATA_DIR = DATA
const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
const pid = getProjectId(BASE)
await indexProjectParallel(pid, BASE, {})
const { detectOrphans } = await import(path.join(ROOT, "src/intelligence/patterns/orphans.ts"))
const rep: any = await detectOrphans(pid as any, { timeBudgetMs: 0, maxResults: 50 })
const t = rep.findings.find((f: any) => f.location.file === "src/target.ts")
console.log("target.ts reported:", !!t)
console.log("suppressed:", JSON.stringify(rep.summary.suppressedByReason))
console.log("candidates:", rep.summary.candidatesTotal, "symbols scanned:", rep.summary.scannedSymbols)
const { DatabaseSync } = await import("node:sqlite")
const db = new DatabaseSync(path.join(DATA, "projects", pid, "brain.db"), { readOnly: true } as any)
console.log("--- rows naming lonelyFeature ---")
for (const r of db.prepare("SELECT relationship_type t, source_symbol_id s, target_external e, metadata m FROM brain_relationship WHERE target_external LIKE '%lonelyFeature%'").all() as any[])
  console.log(` t=${r.t} src=${String(r.s).slice(0,12)} meta=${String(r.m).slice(0,150)}`)
