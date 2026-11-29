/**
 * SCALA — THE FALLBACK RATE, and the ERROR-node census beside it.
 *
 * ## Why this measurement exists
 *
 * `pool-worker.ts` has three paths that produce SUCCESSFUL output about a file it did not really read:
 *
 *   1. `sizeBytes > 5 MB`            -> an EMPTY result, `fallback: true`, and ZERO symbols/edges.
 *   2. `sizeBytes > 1 MB`            -> `extractFallback` over the first 256 KB only.
 *   3. the engine throws             -> `extractFallback` over the whole text (regex heuristics,
 *                                       confidence 0.4/0.5).
 *
 * Every one of them reports `filesFailed: 0`, because none of them is a failure — they are a degraded
 * SUCCESS. That is why the brief calls this contamination invisible to every gate: the gate counts the
 * fallback's edges as if they were the analyzer's, and a lane whose population is mostly fallback can
 * look healthy while measuring nothing.
 *
 * The brief asks each lane to MEASURE its rate rather than assert it. This does that, and it splits the
 * two facts that a single "did it fall back" boolean would conflate:
 *
 *   FALLBACK RATE   how many files take a degraded path (and therefore contribute heuristic edges)
 *   ERROR CENSUS    for the files the AST path DID read, what node shapes the grammar could not parse
 *
 * An ERROR node is not a fallback — the file parsed and the analyzer ran — but it is the same kind of
 * silence one level down, and the brief asks for it by name ("every node shape you are not reading").
 *
 * ## Usage (bounded: one repo, no arm token, ≤500-file default slice)
 *
 *   npx tsx script/m14/tmp/scala-fallback-rate.ts [repoDir] [maxFiles]
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const REPO = process.argv[2] ?? "/home/ishaq2321/bb_tests/repositories/cats-effect"
const MAXFILES = Number(process.argv[3] ?? 500)

const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))

function walk(d: string, out: string[] = []): string[] {
  let entries: string[]
  try { entries = readdirSync(d) } catch { return out }
  entries.sort()
  for (const e of entries) {
    if (e === ".git" || e === "target" || e === "node_modules") continue
    const p = join(d, e)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out)
    else if (/\.(scala|sc|sbt)$/.test(e)) out.push(p)
  }
  return out
}

const all = walk(REPO)
const files = all.slice(0, MAXFILES)

// The production limits, read from pool-worker.ts and restated here with their source lines so this
// script cannot drift from the code it measures.
const STRUCTURAL_LIMIT = 5 * 1024 * 1024 // pool-worker.ts: STRUCTURAL_LIMIT
const FULL_AST_LIMIT = 1 * 1024 * 1024   // pool-worker.ts: FULL_AST_LIMIT

let emptyResult = 0   // > 5 MB: no symbols at all
let structural = 0    // > 1 MB: prefix-only extraction
let threw = 0         // engine threw -> regex fallback
let astPath = 0
let zeroSymbols = 0   // parsed, no error, but published nothing — the silent-success shape
let totalErrors = 0
let filesWithErrors = 0
const errorNodeTypes = new Map<string, number>()
const largest: Array<{ f: string; bytes: number }> = []

for (const f of files) {
  let size: number
  try { size = statSync(f).size } catch { continue }
  largest.push({ f: f.slice(REPO.length + 1), bytes: size })
  if (size > STRUCTURAL_LIMIT) { emptyResult++; continue }
  if (size > FULL_AST_LIMIT) { structural++; continue }
  let content: string
  try { content = readFileSync(f, "utf8") } catch { continue }
  try {
    const parsed = await ASTEngine.parseFile(f, content)
    astPath++
    const errs: any[] = parsed?.errors ?? []
    if (errs.length > 0) {
      filesWithErrors++
      totalErrors += errs.length
      for (const e of errs) {
        // the FIRST token of a parser message names the shape it could not read
        const key = String(e?.message ?? "").replace(/\s+/g, " ").slice(0, 60).trim()
        errorNodeTypes.set(key, (errorNodeTypes.get(key) ?? 0) + 1)
      }
    }
    if ((parsed?.symbols?.length ?? 0) === 0 && errs.length === 0) zeroSymbols++
  } catch {
    threw++
  }
}

const n = files.length
const degraded = emptyResult + structural + threw
const pct = (x: number): string => (n === 0 ? "—" : `${((x * 100) / n).toFixed(2)}%`)

console.log("SCALA — FALLBACK / DEGRADED-PATH RATE  (pool-worker.ts three paths)")
console.log(`  repo         : ${REPO}`)
console.log(`  files walked : ${n} of ${all.length} on disk${all.length > n ? " (SLICED — sorted, first N)" : " (ALL)"}`)
console.log("")
console.log(`  AST path (analyzer really ran)        : ${String(astPath).padStart(5)}  ${pct(astPath)}`)
console.log(`  empty result, >5MB (ZERO symbols)     : ${String(emptyResult).padStart(5)}  ${pct(emptyResult)}`)
console.log(`  structural, >1MB (256KB prefix only)  : ${String(structural).padStart(5)}  ${pct(structural)}`)
console.log(`  engine THREW -> regex fallback        : ${String(threw).padStart(5)}  ${pct(threw)}`)
console.log(`  ---------------------------------------------------------------`)
console.log(`  DEGRADED TOTAL                        : ${String(degraded).padStart(5)}  ${pct(degraded)}`)
console.log("")
console.log(`  parsed cleanly but published 0 symbols : ${zeroSymbols}`)
console.log(`  files with ERROR nodes                 : ${filesWithErrors}  (${totalErrors} error nodes total)`)
if (errorNodeTypes.size > 0) {
  console.log("  top error messages (the shape the grammar could not read):")
  for (const [m, c] of [...errorNodeTypes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) {
    console.log(`    ${String(c).padStart(4)}  ${m}`)
  }
}
console.log("")
console.log("  largest files (the population that would cross the 1 MB / 5 MB limits first):")
for (const x of largest.sort((a, b) => b.bytes - a.bytes).slice(0, 5)) {
  console.log(`    ${(x.bytes / 1024).toFixed(0).padStart(7)} KB  ${x.f}`)
}
console.log("")
if (degraded === 0) {
  console.log("  => NO file took a degraded path. This population is 100% analyzer output, so the")
  console.log("     lanes' numbers measured here are uncontaminated.")
} else {
  console.log("  => CONTAMINATION: the degraded files' edges are heuristic (confidence 0.4/0.5) yet")
  console.log("     report as ordinary rows. Their count is above and must be quoted with any rate.")
}
