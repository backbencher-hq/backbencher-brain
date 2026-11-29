import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = "duckdb"
const dir = path.join(CR, repo)
const files = execFileSync("git", ["-C", dir, "ls-files"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\n").filter((f) => f.endsWith(".swift")).slice(0, 45)
await getParser("swift")
const kinds: Record<string, number> = {}
const ownersWithOwner: Record<string, number> = {}
for (const rel of files) {
  try {
    const r: any = await (parseFile as any)(path.join(dir, rel), dir)
    for (const s of r.symbols || []) {
      kinds[s.kind] = (kinds[s.kind] || 0) + 1
      if (s.ownerName) ownersWithOwner[s.kind] = (ownersWithOwner[s.kind] || 0) + 1
    }
  } catch {}
}
console.log("symbol kinds:", JSON.stringify(kinds))
console.log("OWNER kinds (ownerName set):", JSON.stringify(ownersWithOwner))
