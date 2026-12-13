// IMP-021 reproduction through the PUBLIC CLI door (bin/bb, which loads dist/).
// Measures: does a truncated answer publish totalsAreLowerBounds:false, and is
// the published total provably a floor?
import { execFileSync } from "node:child_process"
import { writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
const OUT = join(ROOT, "validation/tools/bb_impact/evidence/IMP-021-repro.json")

function call(symbol: string): any {
  const raw = execFileSync(
    "node",
    ["bin/bb", "tool", "bb_impact", "--dir", CORPUS, "--args", JSON.stringify({ symbol })],
    { cwd: ROOT, env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" }, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" },
  )
  return JSON.parse(raw)
}

const rows: any[] = []
for (const symbol of ["Exec", "Session", "NewBoolParameter", "NewArpSpoofer", "createMockLAN"]) {
  const p = call(symbol)
  if (p?.isError) { console.log(`${symbol}: REFUSED`); continue }
  const s = p.summary
  const t = s.traversal ?? {}
  rows.push({
    symbol,
    truncated: s.truncated,
    truncationReason: s.truncationReason,
    truncationReasons: s.truncationReasons,
    totalsAreLowerBounds: t.totalsAreLowerBounds,
    engineCallerRows: t.engineCallerRows,
    callersIfUncapped: t.callersIfUncapped,
    totalCountIfKnown: s.totalCountIfKnown,
    shownCount: s.shownCount,
    directCount: s.directCount,
    engineTruncationReason: t.engineTruncationReason,
  })
  console.log(
    `${symbol.padEnd(16)} truncated=${String(s.truncated).padEnd(5)} lowerBounds=${String(t.totalsAreLowerBounds).padEnd(5)} ` +
      `total=${String(s.totalCountIfKnown).padStart(4)} rows=${String(t.engineCallerRows).padStart(5)} ` +
      `uncapped=${String(t.callersIfUncapped).padStart(5)} reason=${JSON.stringify(s.truncationReason)}`,
  )
}

const bad = rows.filter((r) => r.truncated === true && r.totalsAreLowerBounds === false)
mkdirSync(join(ROOT, "validation/tools/bb_impact/evidence"), { recursive: true })
writeFileSync(OUT, JSON.stringify({ corpus: CORPUS, rows, truncatedButDeclaredExact: bad.map((r) => r.symbol) }, null, 2))
console.log(`\nDEFECT PRESENT on: ${bad.map((r) => r.symbol).join(", ") || "(none)"}`)
console.log(`wrote ${OUT.replace(ROOT + "/", "")}`)
