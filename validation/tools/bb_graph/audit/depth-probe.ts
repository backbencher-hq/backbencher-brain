// Author: Muhammad Ishaq Khan
// GRPH-003: prove the depth numbering the doc must state — root=depth 0, direct
// dependents at depth 0, deepest reported dependent maxDepth-1.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
// chain: d0 -> d1 -> d2 -> d3 -> d4
const SRC = `export function d4(){return 4}
export function d3(){return d4()}
export function d2(){return d3()}
export function d1(){return d2()}
export function d0(){return d1()}
`
async function main() {
  const dir = mkdtempSync(path.join(tmpdir(), "depth-"))
  mkdirSync(path.join(dir, "src"), { recursive: true })
  writeFileSync(path.join(dir, "src", "chain.ts"), SRC)
  const projectId = getProjectId(dir)
  await indexProjectParallel(projectId, dir, {})
  for (const md of [1, 2, 3, 5]) {
    const r: any = await graphTraversal(projectId, "d0", { direction: "callees", maxDepth: md })
    // The compact edge carries the endpoint ID; the answer's node table carries
    // the name. Resolve through the table so the printed depth map is TRUE.
    // Edges carry `from`/`to` IDs; the node table is keyed by that ID and holds
    // the name. Resolve through it so the printed depth map is TRUE.
    const nodes = r.nodes ?? {}
    const nodeName = (id: string) => {
      if (nodes[id]?.name) return nodes[id].name
      for (const k of Object.keys(nodes)) if (nodes[k]?.id === id || k === id) return nodes[k].name
      return String(id).split(":").slice(-2, -1)[0] ?? id
    }
    const ds = (r.callees ?? []).map((e: any) => `${nodeName(e.to ?? e.targetId)}@${e.depth}:${e.relationshipType}`)
    console.log(`maxDepth=${md} maxDepthReached=${r.summary?.maxDepthReached} depthCapped=${r.summary?.depthCapped} callees=${JSON.stringify(ds)}`)
  }
  process.exit(0)
}
main()
