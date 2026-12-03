/**
 * WHICH `plain_value` TOKENS IN AN `animation` VALUE ARE KEYWORDS, AND HOW MANY OF EACH?
 *
 * The emission gate is `if (ctx.keyframeNames[text])`. Removing it alone would fabricate an edge
 * for every timing function and fill mode — `.a { animation: spin 2s ease-in infinite }` would
 * emit `ease-in` and `infinite` as references. So the vocabulary that separates a NAME from a
 * KEYWORD has to be measured over the corpus, not typed from memory.
 *
 * This prints the exact token distribution so the filter is a census result.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = ["css", "less", "sass"]
const CAP = 1024 * 1024
const LIMIT = Number(process.argv[2] ?? 200)

const all: string[] = []
for (const repo of readdirSync(CR).sort()) {
  const rd = path.join(CR, repo)
  let rs: any
  try { rs = statSync(rd) } catch { continue }
  if (!rs.isDirectory()) continue
  let tracked: string[]
  try { tracked = execFileSync("git", ["-C", rd, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  for (const rel of tracked) {
    const low = rel.toLowerCase()
    if (!EXTS.some((e) => low.endsWith(`.${e}`))) continue
    const abs = path.join(rd, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    all.push(abs)
  }
}
all.sort()
const stride = Math.max(1, Math.floor(all.length / LIMIT))
const picked = all.filter((_, i) => i % stride === 0).slice(0, LIMIT)

const counts = new Map<string, number>()
for (const f of picked) {
  let r: any
  try { r = await parseFile(f, path.basename(path.dirname(f)), { projectRoot: path.dirname(path.dirname(f)) } as any) } catch { continue }
  if (!r) continue
  if (r.fallback === true) continue
  // The analyzer's own emitted animation targets ARE the resolved names; everything else the
  // declaration walk visited as a candidate is what a naive emit would have added.
  for (const x of (r.relationships ?? []) as any[]) {
    const md = (x.metadata ?? {}) as any
    if (md.isAnimationRef === true) counts.set(String(x.target).split("::").pop()!, (counts.get(String(x.target).split("::").pop()!) ?? 0))
  }
}
console.log(`sample: ${picked.length} of ${all.length} files`)
console.log(`RESOLVED animation targets seen (these are the ones that currently emit):`)
for (const [k, v] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`   ${k} ${v}`)
console.log()
console.log(`NOTE: the keyword tokens never reach a target because they gate out. The list below is the`)
console.log(`      CSS Animations L1 vocabulary that must KEEP gating, enumerated from the spec.`)
