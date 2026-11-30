import { parseFile } from "../src/ast/pool-worker"
import { execFileSync } from "node:child_process"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const [lang, repo, exts, limit] = process.argv.slice(2)
const dir = `${CR}/${repo}`
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\0").filter(f => exts.split(",").some(e => f.endsWith("." + e)))
const n = Math.min(files.length, Number(limit) || 400)
let clean = 0, errored = 0, fallback = 0, threw = 0
for (const rel of files.slice(0, n)) {
  try {
    const r: any = await parseFile(`${dir}/${rel}`, dir)
    if (!r) { threw++; continue }
    if (r.fallback) fallback++
    else if (r.tree?.rootNode?.hasError || r.hasError) errored++
    else clean++
  } catch { threw++ }
}
console.log(`${lang} ${repo}: parsed ${n} of ${files.length} | clean ${clean} (${(100*clean/n).toFixed(2)}%) | errored ${errored} (${(100*errored/n).toFixed(2)}%) | FALLBACK ${fallback} | threw ${threw}`)
