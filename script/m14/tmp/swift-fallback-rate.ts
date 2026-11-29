// THE FALLBACK RATE, MEASURED PROPERLY.
//
// A file the grammar cannot parse does not FAIL in production: `parseFile` catches and returns a
// SUCCESSFUL fallback at confidence 0.4/0.5 (pool-worker.ts:458/:484) with `filesFailed: 0`, so no
// gate counter sees it. The only way to measure the hole is to compare the relationship confidences
// the analyzer emits (0.9–1.0) against the fallback's (0.4/0.5) and count the files it touched.
import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { execFileSync } from "node:child_process"
const CR = "/home/ishaq2321/bb_tests/repositories"
await getParser("swift")
let files = 0, fallbackFiles = 0, errFiles = 0, rels = 0, fallbackRels = 0, crashed = 0
const conf = new Map<number, number>()
const byType = new Map<string, number>()
for (const repo of ["alamofire", "ghostty", "duckdb"]) {
  const dir = CR + "/" + repo
  const list = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0").filter((f) => f.endsWith(".swift"))
  for (const rel of list) {
    files++
    let r: any
    try { r = await (parseFile as any)(dir + "/" + rel, dir) } catch { crashed++; continue }
    if (r?.fallback) fallbackFiles++
    if ((r?.errors?.length ?? 0) > 0) errFiles++
    for (const x of r?.relationships ?? []) {
      rels++
      if (x?.confidence === 0.4 || x?.confidence === 0.5) {
        fallbackRels++
        conf.set(x.confidence, (conf.get(x.confidence) ?? 0) + 1)
        byType.set(String(x.type), (byType.get(String(x.type)) ?? 0) + 1)
      }
    }
  }
  console.log(`  ${repo}: done (files ${files} · fallback ${fallbackFiles})`)
}
console.log(`\nSWIFT FALLBACK RATE over 3 repos:`)
console.log(`  files parsed          ${files}`)
console.log(`  files CRASHED         ${crashed}`)
console.log(`  files in FALLBACK     ${fallbackFiles}  (${((fallbackFiles/files)*100).toFixed(2)}%)`)
console.log(`  files with parse errs ${errFiles}`)
console.log(`  relationships         ${rels}`)
console.log(`  low-conf rels (0.4/0.5) ${fallbackRels}  (${((fallbackRels/rels)*100).toFixed(2)}%)`)
console.log(`  BY CONFIDENCE: ${JSON.stringify([...conf])}`)
console.log(`  BY TYPE:       ${JSON.stringify([...byType])}`)
