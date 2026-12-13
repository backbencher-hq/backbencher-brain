// IMP-022: does a DEPTH-CAPPED answer claim to be complete?
//
// `bb_impact` fixes maxDepth at 5 and does not expose it as an option, so a
// reader has no lever to ask for more. Its completion machinery checks
// `reasons.includes("caller-depth-cap-reached")` — a reason the engine
// deliberately STOPPED emitting (GRPH-001 moved it to the separate
// `depthCapped` flag, because a depth cap withholds nothing inside the requested
// scope). So that guard is dead, and the counting walk shares the same maxDepth
// and therefore cannot see past the cap either: it agrees with a truncated set
// and the answer is declared complete.
//
// This probe measures it on the real corpus: for roots whose walk reached the
// last expandable depth, compare the published total against an unbounded BFS.
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { walk } from "./ground-truth"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"

function call(symbol: string): any {
  return JSON.parse(
    execFileSync("node", ["bin/bb", "tool", "bb_impact", "--dir", CORPUS, "--args", JSON.stringify({ symbol })], {
      cwd: ROOT,
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" },
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8",
    }),
  )
}

const ROOTS = process.argv.slice(2)
const rows: any[] = []
for (const symbol of ROOTS) {
  const p = call(symbol)
  if (p?.isError) continue
  const s = p.summary
  const rootId = p.data.root.id
  const atBoundary = (s.traversal?.depthReached ?? -1) >= (s.budget?.maxDepth ?? 5) - 1
  // The unbounded truth: same rows, no depth cap.
  const deep = walk(rootId, { maxDepth: 64 })
  rows.push({
    symbol,
    publishedTotal: s.totalCountIfKnown,
    publishedShown: s.shownCount,
    truncated: s.truncated,
    depthReached: s.traversal?.depthReached,
    maxDepth: s.budget?.maxDepth,
    atBoundary,
    countVerification: s.countVerification,
    unboundedTotal: deep.dependents.length,
    hiddenByDepth: Math.max(0, deep.dependents.length - (s.totalCountIfKnown ?? 0)),
  })
  const r = rows[rows.length - 1]!
  console.log(
    `${symbol.padEnd(22)} total=${String(r.publishedTotal).padStart(4)} unbounded=${String(r.unboundedTotal).padStart(4)} ` +
      `hidden=${String(r.hiddenByDepth).padStart(4)} depth=${r.depthReached}/${r.maxDepth} atBoundary=${String(r.atBoundary).padEnd(5)} ` +
      `truncated=${String(r.truncated).padEnd(5)} complete=${JSON.stringify(r.countVerification?.complete)}`,
  )
}
writeFileSync(join(ROOT, "validation/tools/bb_impact/evidence/IMP-022-depth-corpus.json"), JSON.stringify({ corpus: CORPUS, rows }, null, 2))
const bad = rows.filter((r) => r.atBoundary && r.hiddenByDepth > 0 && r.truncated === false)
console.log(`\nSILENT UNDER-REPORT at the depth boundary: ${bad.length}/${rows.filter((r) => r.atBoundary).length} boundary roots`)
console.log(`  ${bad.map((b) => `${b.symbol}(+${b.hiddenByDepth})`).join(", ") || "(none)"}`)
console.log("wrote validation/tools/bb_impact/evidence/IMP-022-depth-corpus.json")
