// Isolate: does indexProjectParallel alone trigger the Zone OOM on Node 24/tsx?
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"

const root = mkdtempSync(path.join(tmpdir(), "bb-sys025-"))
mkdirSync(path.join(root, "src"), { recursive: true })
writeFileSync(path.join(root, "src", "a.py"), "def f():\n    return 1\n")
writeFileSync(path.join(root, "src", "b.ts"), "export const x = 1\n")
const projectId = getProjectId(root)
console.log("indexing...")
await indexProjectParallel(projectId, root, {})
console.log("INDEXED OK")
