// Author: Muhammad Ishaq Khan
// Is a repeated callee edge the same stored ROW emitted twice, or two distinct
// rows? (GRPH-008 candidate.)
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const SRC = `export function d2(){return 2}
export function d1(){return d2()}
export function d0(){return d1()}
`
async function main() {
  const dir = mkdtempSync(path.join(tmpdir(), "dup-"))
  mkdirSync(path.join(dir, "src"), { recursive: true })
  writeFileSync(path.join(dir, "src", "c.ts"), SRC)
  const projectId = getProjectId(dir)
  await indexProjectParallel(projectId, dir, {})
  const r: any = await graphTraversal(projectId, "d0", { direction: "callees", maxDepth: 3 })
  for (const e of r.callees) {
    console.log(JSON.stringify({ rowId: e.rowId, target: e.target?.name, targetId: e.targetId, depth: e.depth, kind: e.relationshipType, via: e.targetMatch }))
  }
  console.log("total:", r.totalCallees, "returned:", r.callees.length)
  process.exit(0)
}
main()
