/**
 * NEGATIVE CONTROL for the scala cause census — does the classifier FAIL when its own defect is
 * planted? A check that cannot fail is not evidence.
 *
 * THE DEFECT THIS CONTROL PLANTS IS THE ONE THIS LANE ACTUALLY SHIPPED AND CAUGHT IN ITS OWN FIRST
 * RUN: a cause keyed on a SPELLING instead of on the project's DECLARATIONS. The first census read
 * `platformName` off the closed list alone and priced 82,802 `references` rows as "a platform name
 * the project does not declare" — while 63,300 of them were `ambBoth`, i.e. the project declares
 * that name MORE THAN ONCE and the class is self-contradictory by construction. The corrected rule
 * adds the declaration test. This control proves the two rules DISAGREE on real data.
 *
 * ARM 1 (planted defect): classify on the spelling alone, ignoring whether the project declares it.
 * ARM 2 (the shipped rule): require that the project declares NOTHING under the name.
 * The control PASSES only if arm 1 reports at least one row that is ALSO `ambBoth` — a row the
 * project demonstrably declares twice, which no "the project does not declare this" cause may hold.
 */
import { readFileSync } from "node:fs"
const DUMP = process.argv[2]
if (!DUMP) { console.error("usage: scala-census-control.ts <dumpFile>"); process.exit(2) }
const PLATFORM = new Set(["Unit","Int","Long","Throwable","Boolean","String","Any","Nothing",
  "Byte","AnyRef","Double","Short","Float","Char","AnyVal","Null"])

let planted = 0, plantedAmbiguous = 0, shipped = 0
const witness: string[] = []
for (const line of readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const f = line.split("\t")
  if (f.length < 5) continue
  const [, type, outcome, tgt] = f
  if (outcome !== "ambBoth" && outcome !== "ambDeclOnly" && outcome !== "unresolved") continue
  if (type !== "references") continue
  if (!PLATFORM.has(tgt)) continue
  planted++
  // ARM 1 WOULD CLAIM: "a platform name the project does not declare."
  // THE CONTRADICTION: the outcome says the project declares it 2+ times.
  if (outcome === "ambBoth" || outcome === "ambDeclOnly") {
    plantedAmbiguous++
    if (witness.length < 3) witness.push(`${tgt} @ ${outcome} (${f[4]})`)
  }
}
// ARM 2 only speaks where the project declares nothing; over this dump that is the `unresolved` rows.
shipped = 0
for (const line of readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const f = line.split("\t")
  if (f.length < 5) continue
  if (f[1] !== "references" || f[2] !== "unresolved" || !PLATFORM.has(f[3])) continue
  shipped++
}
console.log(`arm 1 (spelling only)      : ${planted} row(s) would be called "a platform name the project does not declare"`)
console.log(`  of which the PROJECT DECLARES 2+ TIMES: ${plantedAmbiguous}`)
for (const w of witness) console.log(`    witness: ${w}`)
console.log(`arm 2 (shipped, adds the declaration test): ${shipped} row(s)`)
const ok = plantedAmbiguous > 0
console.log(`\n${ok ? "CONTROL PASSES — the planted rule is REFUTED by the data" : "*** CONTROL FAILS — the planted defect did not fire, so this control proves nothing ***"}`)
process.exit(ok ? 0 : 1)
