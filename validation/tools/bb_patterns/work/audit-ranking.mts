// PATT-011: is the TOP PAGE the 25 things a human should look at first?
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
const comb = JSON.parse(readFileSync("validation/tools/bb_patterns/work/audit-combined.json", "utf8"))
// The engine's own order, as the handler would cut it (no partial-file demotion here,
// which only moves whole bands): confidence desc, then loc desc, then file.
const rows = (comb.rows as any[]).slice().sort((a, b) => b.confidence - a.confidence || (b.loc ?? 0) - (a.loc ?? 0) || String(a.file).localeCompare(String(b.file)))
for (const n of [10, 25, 50, 100]) {
  const page = rows.slice(0, n)
  const dead = page.filter((r) => r.dead).length
  console.log(`top ${String(n).padStart(3)}: ${dead} not-cleared (${(dead / n * 100).toFixed(0)}%), ${n - dead} measured false positive`)
}
console.log("\n--- TOP 25 IN ENGINE ORDER ---")
for (const [i, r] of rows.slice(0, 25).entries()) {
  console.log(`${String(i + 1).padStart(2)}. ${r.dead ? "?" : "FP"} conf=${r.confidence.toFixed(2)} loc=${String(r.loc).padStart(5)} ${String(r.symbol ?? "-").padEnd(24)} ${r.file}:${r.line}  [${r.reasons.join(",") || "uncleared"}]`)
}
// for the file candidates, see what they are
const files = (comb.rows as any[]).filter((r) => !r.symbol)
