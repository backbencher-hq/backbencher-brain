// Decisive test: is the HOLLOW flag a property of a LANE or of the MARKER? If the set of flagged lanes
// is EXACTLY the set of lanes carrying __byKind, the rule measures the marker, not a defect.
import { readFileSync, existsSync, readdirSync } from "node:fs"
const DIR = "validation/m14/instruments"
const withMarker = new Set(), flagged = new Set()
for (const lang of readdirSync(DIR).sort()) {
  const p = `${DIR}/${lang}/incoming-declaration.json`
  if (!existsSync(p)) continue
  let d; try { d = JSON.parse(readFileSync(p, "utf8")) } catch { continue }
  if (d?.causeRulings?.__byKind) withMarker.add(lang)
  // the "walls-dispositioned" rule as written: every entry needs a parseable population
  for (const [, r] of Object.entries(d?.causeRulings ?? {})) {
    const ok = typeof r?.population === "string" && /parsed=\d+\/\d+\s+admitted=\d+/.test(r.population)
    if (!ok) { flagged.add(lang); break }
  }
}
const onlyFlagged = [...flagged].filter((l) => !withMarker.has(l))
const onlyMarker = [...withMarker].filter((l) => !flagged.has(l))
console.log(`carrying __byKind : ${withMarker.size}`)
console.log(`HOLLOW-flagged    : ${flagged.size}`)
console.log(`flagged WITHOUT the marker: ${onlyFlagged.length} ${onlyFlagged.join(",")}`)
console.log(`carrying the marker but NOT flagged: ${onlyMarker.length} ${onlyMarker.join(",")}`)
console.log(`\n=> flagged === carries-__byKind: ${onlyFlagged.length === 0 && onlyMarker.length === 0}`)
