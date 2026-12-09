import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
const SRC = "package p;\n\npublic class Chain {\n  static int gammaJ() { return 1; }\n  static int betaJ() { return gammaJ(); }\n}\n"
async function main() {
  const dir = mkdtempSync(path.join(tmpdir(), "qn-"))
  mkdirSync(path.join(dir, "src"), { recursive: true })
  writeFileSync(path.join(dir, "src", "Chain.java"), SRC)
  const projectId = getProjectId(dir)
  await indexProjectParallel(projectId, dir, {})
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  for (const r of raw.prepare("SELECT name, qualified_name, symbol_type FROM brain_symbol WHERE project_id=?").all(projectId) as any[]) {
    console.log(JSON.stringify(r))
  }
  process.exit(0)
}
main()
