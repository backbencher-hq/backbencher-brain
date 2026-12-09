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
  const dir = mkdtempSync(path.join(tmpdir(), "shape-"))
  mkdirSync(path.join(dir, "src"), { recursive: true })
  writeFileSync(path.join(dir, "src", "c.ts"), SRC)
  const projectId = getProjectId(dir)
  await indexProjectParallel(projectId, dir, {})
  const r: any = await graphTraversal(projectId, "d0", { direction: "callees", maxDepth: 2 })
  console.log("NODE KEYS:", Object.keys(r.nodes ?? {}))
  console.log("FIRST NODE:", JSON.stringify(Object.values(r.nodes ?? {})[0]))
  console.log("FIRST EDGE:", JSON.stringify((r.callees ?? [])[0], null, 1).slice(0, 700))
  process.exit(0)
}
main()
