// PATT-024: find a mention shape that (a) produces an UNANCHORED row (source_symbol_id NULL)
// and (b) is NOT an executable position — i.e. exactly the class the name channel clears on
// and the PATT-012 measured defect describes.
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const BASE = path.join(ROOT, "validation/tools/bb_patterns/work/p024a-fix")
const DATA = path.join(ROOT, "validation/tools/bb_patterns/work/p024a-data")
rmSync(BASE, { recursive: true, force: true }); rmSync(DATA, { recursive: true, force: true })
mkdirSync(path.join(BASE, "src"), { recursive: true }); mkdirSync(DATA, { recursive: true })
writeFileSync(path.join(BASE, "src/target.ts"), "export function lonelyFeature() {\n  return 'x'\n}\n")
writeFileSync(path.join(BASE, "src/consumer.ts"), [
  "const obj = { lonelyFeature: 1 }",        // object KEY
  "const prose = 'call lonelyFeature soon'", // string literal
  "export function unrelated() {",
  "  const { lonelyFeature: renamed } = obj", // destructuring
  "  return renamed",
  "}",
].join("\n") + "\n")
writeFileSync(path.join(BASE, "package.json"), JSON.stringify({ name: "a", version: "1.0.0" }))
process.env.BB_DATA_DIR = DATA
const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
const pid = getProjectId(BASE)
await indexProjectParallel(pid, BASE, {})
const { DatabaseSync } = await import("node:sqlite")
const db = new DatabaseSync(path.join(DATA, "projects", pid, "brain.db"), { readOnly: true } as any)
console.log("--- rows naming lonelyFeature (src NULL = unanchored) ---")
for (const r of db.prepare("SELECT relationship_type t, source_symbol_id s, metadata m FROM brain_relationship WHERE target_external LIKE '%lonelyFeature%'").all() as any[])
  console.log(` t=${r.t} src=${r.s === null ? "NULL" : "ANCHORED"} meta=${String(r.m).slice(0,130)}`)
const { detectOrphans } = await import(path.join(ROOT, "src/intelligence/patterns/orphans.ts"))
const rep: any = await detectOrphans(pid as any, { timeBudgetMs: 0, maxResults: 50 })
console.log("target.ts reported:", rep.findings.some((f: any) => f.location.file === "src/target.ts"))
