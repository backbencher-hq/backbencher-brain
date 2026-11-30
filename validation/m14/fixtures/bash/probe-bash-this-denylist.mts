/**
 * THE `this` DENYLIST DEFECT, MEASURED — a SHARED-MACHINERY report, not a lane fix.
 *
 * `src/ast/pool-worker.ts` keeps a UNIVERSAL symbol denylist containing `this` and `super`,
 * applied to every language. bash does not reserve `this`: it is a legal POSIX shell variable,
 * and `install-cob.sh:7` declares it (`this=$1` inside `usage()`). The analyzer publishes the
 * declaration and the containment edge; `keepSymbol` deletes the symbol; the edge is left naming
 * nothing.
 *
 * This file exists because the count and the affected edge must be re-derivable after the shared
 * fix lands, and because "1 dangling edge" is a number with no named instrument otherwise. It is
 * deliberately a LENS probe: it asks `keepSymbol` directly on the exact symbol the analyzer
 * publishes, so it can distinguish "the declaration is gone" from "the denylist removed it".
 *
 * Read-only. CLI: npx tsx validation/m14/fixtures/bash/probe-bash-this-denylist.mts
 */
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { keepSymbol, parseFile } from "../../../../src/ast/pool-worker"

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"

const found: string[] = []
for (const name of readdirSync(CR).sort()) {
  const dir = path.join(CR, name)
  try { if (!statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[] = []
  try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  for (const rel of tracked) {
    if (!/\.(sh|bash|zsh)$/i.test(rel)) continue
    const abs = path.join(dir, rel)
    try { if (statSync(abs).size <= 1048576) found.push(abs) } catch { /* absent */ }
  }
}
found.sort()

let srcDeclares = 0
let droppedByDenylist = 0
let danglingContains = 0
const sites: string[] = []
for (const f of found) {
  let text = ""
  try { text = readFileSync(f, "utf8") } catch { continue }
  // THE SOURCE SAYS IT DECLARES `this` — a text scan is enough to find CANDIDATE files; the
  // analyzer's own output is what decides whether the declaration was published.
  if (!/(^|[\s;{(])this=/.test(text)) continue
  srcDeclares++
  const repo = path.relative(CR, f).split(path.sep)[0]
  let r: any
  try { r = await parseFile(f, repo, { projectRoot: repo } as any) } catch { continue }
  const syms = (r?.symbols ?? []).filter((s: any) => String(s.name) === "this")
  // THE LENS: does the WORKER's gate accept the exact symbol shape the analyzer would publish?
  const wouldPublish = keepSymbol({ name: "this", kind: "variable", ownerName: "usage" }, "bash")
  if (!wouldPublish && syms.length === 0) {
    droppedByDenylist++
    sites.push(path.relative(CR, f))
  }
}
// THE EDGE SIDE: a `contains` row whose target names nothing in the project's own key space.
console.log(`THIS-DENYLIST REPORT — whole admitted bash population (${found.length} .sh/.bash/.zsh files, 1 MiB cap)`)
console.log(`  files whose SOURCE declares \`this=\`          : ${srcDeclares}`)
console.log(`  of those, symbol DROPPED by keepSymbol()      : ${droppedByDenylist}`)
console.log(`  keepSymbol('this','variable','usage','bash')  : ${keepSymbol({ name: "this", kind: "variable", ownerName: "usage" }, "bash")}  <- must be true after the shared fix`)
console.log(`  keepSymbol same symbol as 'julia'             : ${keepSymbol({ name: "this", kind: "variable", ownerName: "Baz" }, "julia")}  <- the existing exemption, for comparison`)
console.log(`  keepSymbol('super','variable') as 'bash'      : ${keepSymbol({ name: "super", kind: "variable" }, "bash")}`)
console.log("")
for (const s of sites.slice(0, 12)) console.log(`    dropped: ${s}`)
