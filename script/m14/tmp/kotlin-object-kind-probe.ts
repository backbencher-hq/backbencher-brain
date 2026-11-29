/** Does kotlin publish `object`/`companion object` as a kind OWNER_CLASS_LIKE cannot see? */
import { parseFile } from "../../../src/ast/pool-worker"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const dir = path.join(CR, "Exposed")
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter((f) => f.endsWith(".kt") || f.endsWith(".kts"))
const OWNER_CLASS_LIKE = new Set(["class", "interface", "trait", "enum"])
async function main() {
  let objects = 0, companions = 0, objectKindClass = 0, callsTotal = 0, callsWithOwner = 0
  for (const rel of files) {
    let r: any
    try { r = await (parseFile as any)(path.join(dir, rel), dir) } catch { continue }
    if (!r || r.fallback) continue
    for (const s of r.symbols ?? []) {
      const md = s.metadata ?? {}
      if (md.isObject) { objects++; if (OWNER_CLASS_LIKE.has(String(s.kind))) objectKindClass++ }
      if (md.isCompanion || String(s.name) === "Companion") companions++
    }
    for (const x of r.relationships ?? []) {
      if (String(x.type) !== "calls") continue
      callsTotal++
      if (x.metadata?.owner) callsWithOwner++
    }
  }
  console.log(JSON.stringify({ objects, objectKindClass, companions, callsTotal, callsWithOwner }, null, 2))
}
main()
