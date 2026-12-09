// How much of the census is declared as an OVERRIDE, i.e. a member a framework or a
// base class calls by contract rather than by a recorded call edge?
//
// Reads the source at the finding's own line: the declaration is an override when the
// line above it (skipping annotations/blank lines) carries `@override` (Dart/TS),
// `override ` (Swift/Kotlin), or the declaration is a known lifecycle member.
import { readFileSync, existsSync } from "node:fs"
const census = JSON.parse(readFileSync("validation/tools/bb_patterns/work/audit-census-live.json", "utf8"))
const ROOT = "<corpus-root>/SampleApp/"
const cache = new Map<string, string[] | null>()
function lines(rel: string): string[] | null {
  if (cache.has(rel)) return cache.get(rel)!
  const p = ROOT + rel
  let v: string[] | null = null
  if (existsSync(p)) { try { v = readFileSync(p, "utf8").split("\n") } catch { v = null } }
  cache.set(rel, v)
  return v
}
const MARK = /^\s*(@override|override\b|@OverRide|@Override)/
const findings = (census.findings as any[]).filter((f) => f.symbol)
let override = 0, other = 0
const overrideNames: Record<string, number> = {}
const otherNames: Record<string, number> = {}
for (const f of findings) {
  const t = lines(f.file)
  let isOverride = false
  if (t) {
    // the declaration may be a multi-line signature; scan up to 3 lines above for the marker
    for (let i = Math.max(0, f.line - 4); i < Math.min(t.length, f.line); i++) {
      if (MARK.test(t[i])) { isOverride = true; break }
    }
  }
  if (isOverride) { override++; overrideNames[f.symbol] = (overrideNames[f.symbol] ?? 0) + 1 }
  else { other++; otherNames[f.symbol] = (otherNames[f.symbol] ?? 0) + 1 }
}
console.log("symbol candidates:", findings.length)
console.log("declared @override:", override, `(${(override / findings.length * 100).toFixed(1)}%)`)
console.log("not an override:", other)
console.log("top override names:", JSON.stringify(Object.entries(overrideNames).sort((a, b) => b[1] - a[1]).slice(0, 15)))
console.log("top NON-override names:", JSON.stringify(Object.entries(otherNames).sort((a, b) => b[1] - a[1]).slice(0, 15)))
