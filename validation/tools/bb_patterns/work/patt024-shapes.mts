// Which mention SHAPES produce a target_external row, and what position do they record?
// PATT-024 needs a fixture where a NON-executable mention produces a row, else the
// gate cannot distinguish the fix from doing nothing.
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const BASE = path.join(ROOT, "validation/tools/bb_patterns/work/patt024-shapes-fix")
const DATA = path.join(ROOT, "validation/tools/bb_patterns/work/patt024-shapes-data")
rmSync(BASE, { recursive: true, force: true }); rmSync(DATA, { recursive: true, force: true })
mkdirSync(path.join(BASE, "src"), { recursive: true }); mkdirSync(DATA, { recursive: true })
writeFileSync(path.join(BASE, "src/target.ts"), "export function lonelyFeature() {\n  return 'x'\n}\nexport const lonelyConst = 41\n")
// Four NON-executable mention shapes in a sibling file:
writeFileSync(path.join(BASE, "src/consumer.ts"), [
  "// lonelyFeature appears in this comment",
  "const prose = \"we should call lonelyFeature one day\"",
  "type Alias = typeof lonelyFeature",          // type annotation position
  "const obj = { lonelyFeature: 1 }",           // object key
  "export function unrelated() {\n  return 1\n}",
].join("\n") + "\n")
writeFileSync(path.join(BASE, "package.json"), JSON.stringify({ name: "shapes", version: "1.0.0" }))
process.env.BB_DATA_DIR = DATA
const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
const pid = getProjectId(BASE)
await indexProjectParallel(pid, BASE, {})
const { DatabaseSync } = await import("node:sqlite")
const db = new DatabaseSync(path.join(DATA, "projects", pid, "brain.db"), { readOnly: true } as any)
for (const r of db.prepare("SELECT relationship_type t, target_external e, source_external s, metadata m FROM brain_relationship WHERE target_external LIKE '%lonely%' OR target_external LIKE '%prose%' OR target_external LIKE '%Alias%' OR target_external LIKE '%obj%'").all() as any[])
  console.log(`t=${r.t} ext=${String(r.e).slice(0,40)} src=${String(r.s).slice(0,20)} meta=${String(r.m).slice(0,180)}`)
