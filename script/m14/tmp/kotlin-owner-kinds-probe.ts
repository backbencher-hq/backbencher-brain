/** DOES KOTLIN PUBLISH OWNER KINDS `OWNER_CLASS_LIKE` CANNOT SEE? (lead's question, measured) */
import { parseFile } from "../../../src/ast/pool-worker"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPO = process.argv[2] ?? "Exposed"
const dir = path.join(CR, REPO)
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\0").filter((f) => f.endsWith(".kt") || f.endsWith(".kts"))
const OWNER_CLASS_LIKE = new Set(["class", "interface", "trait", "enum"])
const kinds = new Map<string, number>()
const ownerKinds = new Map<string, number>()
async function main() {
  for (const rel of files) {
    let r: any
    try { r = await (parseFile as any)(path.join(dir, rel), dir) } catch { continue }
    if (!r || r.fallback) continue
    const byName = new Map<string, any>()
    for (const s of r.symbols ?? []) {
      const k = String(s?.kind ?? "?")
      kinds.set(k, (kinds.get(k) ?? 0) + 1)
      if (s?.name) byName.set(String(s.name), s)
    }
    // For every symbol carrying an owner, record the OWNER's kind.
    for (const s of r.symbols ?? []) {
      const o = s?.ownerName
      if (!o) continue
      const owner = byName.get(String(o))
      const k = owner ? String(owner.kind) : "(owner not in file)"
      ownerKinds.set(k, (ownerKinds.get(k) ?? 0) + 1)
    }
  }
  console.log(JSON.stringify({
    repo: REPO, files: files.length,
    allSymbolKinds: [...kinds.entries()].sort((a,b)=>b[1]-a[1]),
    ownerKinds: [...ownerKinds.entries()].sort((a,b)=>b[1]-a[1]),
    OWNER_CLASS_LIKE: [...OWNER_CLASS_LIKE],
    invisibleOwnerKinds: [...ownerKinds.entries()].filter(([k]) => !OWNER_CLASS_LIKE.has(k)).sort((a,b)=>b[1]-a[1]),
  }, null, 2))
}
main()
