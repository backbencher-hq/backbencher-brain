// anlz007-probe.ts — why does testImpact report directTests = [] ?
//
// Replicates script/m65/verify-edge-kind-scoping.ts's fixture byte for byte,
// then opens up the two things the gate cannot see: (a) the walk the engine
// actually receives, and (b) which test-link validation rule rejects each edge.
//
// Usage: npx tsx validation/tools/bb_analyze/work/anlz007-probe.ts

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
process.env.BB_DATA_DIR = mkdtempSync(path.join(tmpdir(), "anlz007-data-"))

const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
const { BrainDatabase } = await import(path.join(ROOT, "src/brain/database.ts"))
const { graphTraversal } = await import(path.join(ROOT, "src/intelligence/graph/graph-engine.ts"))
const { testImpact, TEST_IMPACT_KINDS, validateTestLink } = await import(
  path.join(ROOT, "src/intelligence/testing/test-intel.ts")
)

const project = mkdtempSync(path.join(tmpdir(), "anlz007-proj-"))
mkdirSync(path.join(project, "src"), { recursive: true })
writeFileSync(
  path.join(project, "src", "prod.ts"),
  [
    "export class Host {",
    "  target(): number {",
    "    return 1",
    "  }",
    "}",
    "",
    "export function consumer(): number {",
    "  const h = new Host()",
    "  return h.target()",
    "}",
    "",
  ].join("\n"),
)
writeFileSync(
  path.join(project, "src", "kind.test.ts"),
  [
    "export class TestHost {",
    "  nested(): number {",
    "    return 1",
    "  }",
    "}",
    "",
    "export function realTest(): number {",
    "  return new TestHost().nested()",
    "}",
    "",
  ].join("\n"),
)
writeFileSync(
  path.join(project, "src", "target.test.ts"),
  [
    'import { Host } from "./prod"',
    "",
    "export function testTarget(): number {",
    "  return new Host().target()",
    "}",
    "",
  ].join("\n"),
)

const pid = getProjectId(project) as any
await indexProjectParallel(pid, project, {})
const db: any = await BrainDatabase.getRawInstance(pid)

console.log("=== TEST_IMPACT_KINDS =", JSON.stringify([...TEST_IMPACT_KINDS]))

console.log("\n=== stored rows into `nested` ===")
for (const r of db
  .prepare(
    `SELECT r.relationship_type rel, r.line_number line, r.metadata,
            ss.name srcName, ts.name tgtName
       FROM brain_relationship r
       LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.target_external = ?`,
  )
  .all(pid, "nested") as any[]) {
  console.log(` ${r.srcName} -[${r.rel}]-> ${r.tgtName} @${r.line} meta=${r.metadata}`)
}

console.log("\n=== raw walk: callers(nested), DEFAULT kinds (unscoped) ===")
const unscoped = await graphTraversal(pid, "nested", { direction: "callers", maxDepth: 2 } as any)
for (const e of unscoped.callers) {
  console.log(
    `  ${unscoped.nodes[e.from]?.name} -[${e.relationshipType}]-> depth=${e.depth} kind=${e.targetMatch ?? "?"}`,
  )
}

console.log("\n=== raw walk: callers(nested), TEST_IMPACT_KINDS ===")
const scoped = await graphTraversal(pid, "nested", {
  direction: "callers",
  maxDepth: 2,
  relationshipTypes: [...TEST_IMPACT_KINDS],
} as any)
for (const e of scoped.callers) {
  console.log(
    `  ${scoped.nodes[e.from]?.name} -[${e.relationshipType}]-> depth=${e.depth}`,
  )
}

console.log("\n=== testImpact(nested) full report ===")
const impact = await testImpact(pid as any, "nested", { maxDepth: 2 })
console.log(JSON.stringify(impact, null, 2))

console.log("\n=== testImpact(target) full report (prod target, second test file) ===")
const impact2 = await testImpact(pid as any, "target", { maxDepth: 2 })
console.log(
  JSON.stringify(
    { direct: impact2.directTests, indirect: impact2.indirectTests, retired: impact2.summary },
    null,
    2,
  ),
)

console.log("\n=== manual validation of the realTest edge ===")
const ver = validateTestLink({
  relationshipType: "calls",
  targetExternal: "nested",
  targetName: "nested",
  targetFile: "src/kind.test.ts",
  testFile: "src/kind.test.ts",
  language: "typescript",
  metadata: null,
  testImports: [],
})
console.log(" validateTestLink(calls, same file) =", JSON.stringify(ver))
