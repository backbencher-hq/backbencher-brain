// PATT-010 audit, stage 3: a HAND-VERIFIABLE sample.
//
// Prints, for a deterministic random sample of candidates, the exact source lines a
// human must read to decide the finding. Deterministic seeding means the same sample
// can be re-read and its verdicts re-checked by anyone.
//
// Usage: npx tsx audit-sample.mts <repoRoot> <classified.json> <n> <seed>
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const [repoRoot, classifiedPath, nArg, seedArg] = process.argv.slice(2)
const N = Number(nArg ?? 30)
let seed = Number(seedArg ?? 20261209)
const classified = JSON.parse(readFileSync(classifiedPath, "utf8"))
const repo = resolve(repoRoot!)

/** xorshift32 — deterministic, so the sample is reproducible. */
function rnd(): number {
  seed ^= seed << 13; seed >>>= 0
  seed ^= seed >> 17
  seed ^= seed << 5; seed >>>= 0
  return seed / 0xffffffff
}

const results = classified.results as any[]
const withSymbol = results.filter((r) => r.symbol)
const sample: any[] = []
const pool = [...withSymbol]
for (let i = 0; i < Math.min(N, pool.length); i++) {
  const j = i + Math.floor(rnd() * (pool.length - i))
  ;[pool[i], pool[j]] = [pool[j], pool[i]]
  sample.push(pool[i])
}

const fileCache = new Map<string, string[]>()
function lines(rel: string): string[] | null {
  if (fileCache.has(rel)) return fileCache.get(rel)!
  try {
    const t = readFileSync(resolve(repo, rel), "utf8").split("\n")
    fileCache.set(rel, t)
    return t
  } catch {
    return null
  }
}

for (const s of sample) {
  console.log("=".repeat(100))
  console.log(`FINDING: ${s.rule}  ${s.file}:${s.line}  symbol=${s.symbol}  conf=${s.confidence}`)
  console.log(`VERDICT: ${s.verdict}   clearingClass=${s.clearingClass}`)
  const own = lines(s.file)
  if (own) {
    console.log(`--- OWN SITE (${s.file}) ---`)
    for (let i = Math.max(0, s.line - 2); i < Math.min(own.length, s.line + 2); i++) {
      console.log(`  ${i + 1}| ${own[i]}`)
    }
  } else {
    console.log(`--- OWN SITE UNREADABLE ---`)
  }
  const sites = (s.clearingSites ?? []).slice(0, 3)
  if (sites.length === 0) {
    console.log(`--- NO CALLING SITE ---`)
  }
  for (const site of sites) {
    const t = lines(site.file)
    console.log(`--- MENTION (${site.file}:${site.line}, ${site.category}) ---`)
    if (!t) { console.log("   (unreadable)"); continue }
    for (let i = Math.max(0, site.line - 2); i < Math.min(t.length, site.line + 2); i++) {
      console.log(`  ${i + 1}| ${t[i]}`)
    }
  }
}
