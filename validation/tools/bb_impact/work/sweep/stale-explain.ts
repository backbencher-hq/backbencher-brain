// The 6 depth-0 call-site checks that missed: are they the rows the answer itself
// declared stale? And does the declared line move match the on-disk offset?
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
const SYMBOLS = ["NewBoolParameter", "NewArpSpoofer", "createMockLAN", "NewWiFi", "get", "String", "New", "parse", "NewRestAPI", "NewSessionModule"]
let missed = 0, missedStale = 0, found = 0, foundStale = 0
const detail: any[] = []
for (const symbol of SYMBOLS) {
  let p: any
  try {
    p = JSON.parse(execFileSync("node", ["bin/bb", "tool", "bb_impact", "--dir", CORPUS, "--args", JSON.stringify({ symbol })],
      { cwd: ROOT, env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" }, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }))
  } catch { continue }
  if (p?.isError || !p?.data?.impact) continue
  const rootName = p.data.root.name
  for (const d of p.data.impact) {
    if (d.depth !== 0) continue
    const cs = d.callSite
    if (!cs || cs.kind !== "call-site") continue
    const body = readFileSync(join(CORPUS, cs.file), "utf8").split("\n")
    // The check is the tool's CLAIM, not "the name appears somewhere in the file":
    // the call site it names must carry the call. A file with 40 occurrences of
    // the root's name is not evidence, so the window around the reported line is
    // the only thing measured.
    let hit = false
    for (let delta = -1; delta <= 2 && !hit; delta++) {
      const idx = cs.line - 1 + delta
      if (idx >= 0 && idx < body.length && body[idx]!.includes(rootName)) hit = true
    }
    if (hit) { found++; if (d.stale) foundStale++; continue }
    missed++
    if (d.stale) missedStale++
    detail.push({ symbol, dependent: d.name, file: cs.file, declaredLine: cs.line, declarationLine: d.declarationLine, firstOccurrenceOnDisk: body.findIndex((l) => l.includes(rootName)) + 1, stale: d.stale })
  }
}
console.log(`depth-0 rows located at the reported line: ${found} (of which stale-flagged ${foundStale})`)
console.log(`depth-0 rows NOT at the reported line:     ${missed} (of which stale-flagged ${missedStale})`)
for (const d of detail) console.log(`  ${d.symbol} -> ${d.dependent}  declared callSite ${d.declaredLine} / on-disk ${d.firstOccurrenceOnDisk}  stale=${d.stale}  declarationLine=${d.declarationLine}`)
