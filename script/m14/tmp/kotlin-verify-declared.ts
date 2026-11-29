import { parseFile } from "../../../src/ast/pool-worker"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const dir = path.join(CR, "Exposed")
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter((f) => f.endsWith(".kt") || f.endsWith(".kts"))
const want = ["assertEquals", "selectAll", "where", "insert", "integer", "varchar", "assertTrue", "inProperCase"]
const sites = new Map<string, string[]>()
const owners = new Map<string, Set<string>>()
async function main() {
  for (const rel of files) {
    let r: any
    try { r = await (parseFile as any)(path.join(dir, rel), dir) } catch { continue }
    if (!r || r.fallback) continue
    for (const s of r.symbols ?? []) {
      const n = String(s?.name ?? "")
      if (!want.includes(n)) continue
      const arr = sites.get(n) ?? []
      arr.push(`${rel} kind=${s.kind} owner=${s.ownerName ?? "-"}`)
      sites.set(n, arr)
      const o = owners.get(n) ?? new Set()
      o.add(String(s.kind))
      owners.set(n, o)
    }
  }
  for (const w of want) {
    const s = sites.get(w) ?? []
    console.log(`\n${w}: ${s.length} declaration sites, kinds=${JSON.stringify([...(owners.get(w) ?? [])])}`)
    for (const x of s.slice(0, 5)) console.log("   ", x)
  }
}
main()
