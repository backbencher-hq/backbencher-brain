// PATT-021: what CONSTRUCT makes the tool blind? Classify the un-cleared findings by
// the language feature that hides the use, so the declaration the tool emits can name
// them and the counts are evidence rather than assertion.
//
// Constructs that produce NO syntactic call site in Go, and therefore cannot produce a
// resolved edge:
//   IFACE_DISPATCH   - the method satisfies an interface the project declares; the call
//                      site names the INTERFACE value, not the concrete declaration
//   REFLECTIVE       - MarshalJSON/Write/etc: encoding/json, fmt and io invoke it
//   SORT_INTERFACE   - Len/Swap/Less: sort.Sort invokes it
//   BUILD_VARIANT    - a _linux/_darwin/_windows file: the sibling variant is the one
//                      a given build compiles
//   NONE             - no such excuse: a plain unused declaration
import { readFileSync, writeFileSync } from "node:fs"

const OUT = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/work/patt021"
const verdicts = JSON.parse(readFileSync(`${OUT}/verdicts.json`, "utf8"))
const iface = JSON.parse(readFileSync(`${OUT}/interface-audit.json`, "utf8"))
const byKey = new Map<string, any>()
for (const r of iface.rows) byKey.set(`${r.rule}|${r.file}|${r.line}`, r)

const SORT_NAMES = new Set(["Len", "Swap", "Less"])
const REFLECT_NAMES = new Set(["MarshalJSON", "UnmarshalJSON", "MarshalText", "UnmarshalText",
  "String", "Error", "Write", "Read", "Close", "ServeHTTP", "Scan", "Value"])
const BUILD_VARIANT = /_(linux|darwin|windows|freebsd|openbsd|netbsd|android|ios)(_\w+)?\.go$/

function constructOf(r: any): string {
  const i = byKey.get(`${r.rule}|${r.file}|${r.line}`)
  if (r.rule === "orphaned_file") {
    if (BUILD_VARIANT.test(r.file)) return "BUILD_VARIANT"
    return "NONE"
  }
  if (i && i.interfaces && i.interfaces.length > 0 && i.verdict === "LIVE_VIA_INTERFACE") return "IFACE_DISPATCH"
  if (REFLECT_NAMES.has(r.sym)) return "REFLECTIVE"
  if (SORT_NAMES.has(r.sym)) return "SORT_INTERFACE"
  if (BUILD_VARIANT.test(r.file)) return "BUILD_VARIANT"
  if (i && i.interfaces && i.interfaces.length > 0) return "IFACE_DECLARED"
  return "NONE"
}

const rows = verdicts.rows.map((r: any) => ({ ...r, construct: constructOf(r) }))
const tally: Record<string, { n: number; cleared: number }> = {}
for (const r of rows) {
  const c = (tally[r.construct] ??= { n: 0, cleared: 0 })
  c.n++
  if (r.verdict !== "NO_EVIDENCE") c.cleared++
}
writeFileSync(`${OUT}/constructs.json`, JSON.stringify({ tally, rows }, null, 1))

console.log("construct                       n     cleared   clear-rate")
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1].n - a[1].n)) {
  console.log(`${k.padEnd(30)} ${String(v.n).padStart(5)} ${String(v.cleared).padStart(8)}   ${(v.cleared / v.n * 100).toFixed(1)}%`)
}
const totalCleared = rows.filter((r: any) => r.verdict !== "NO_EVIDENCE").length
const excused = rows.filter((r: any) => r.construct !== "NONE" && r.verdict !== "NO_EVIDENCE").length
console.log(`\ntotal cleared ${totalCleared}/${rows.length}`)
console.log(`of which a named LANGUAGE construct explains the miss: ${excused} (${(excused / totalCleared * 100).toFixed(1)}%)`)
console.log(`no excuse at all (genuine dead-code candidates): ${rows.filter((r: any) => r.construct === "NONE" && r.verdict === "NO_EVIDENCE").length}`)
