// Compare the artifact at HEAD against the DESCRIPTORS AT HEAD (git show), to prove
// whether the global --check-only failure predates this lane's change.
import { execFileSync } from "node:child_process"
import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const repo = path.resolve(import.meta.dirname, "../../../../..")
const head = execFileSync("git", ["stash", "list"], { cwd: repo, encoding: "utf8" })
void head
// Read the committed descriptor set through git, not the working tree.
const names = ["bb_search","bb_ask","bb_analyze","bb_health","bb_patterns","bb_security","bb_visualize","bb_migrate","bb_doc","bb_edit","bb_index","bb_graph","bb_impact","bb_cross_language","bb_annotate","bb_annotations"]
const art = JSON.parse(execFileSync("git", ["show", "HEAD:docs/data/public-tools.json"], { cwd: repo, encoding: "utf8" }))
const dir = mkdtempSync(path.join(tmpdir(), "headdesc-"))
for (const name of names) {
  const src = execFileSync("git", ["show", `HEAD:src/mcp/tools/${name}/descriptor.ts`], { cwd: repo, encoding: "utf8" })
  writeFileSync(path.join(dir, `${name}.ts`), src)
}
console.log("wrote", names.length, "HEAD descriptors to", dir)
