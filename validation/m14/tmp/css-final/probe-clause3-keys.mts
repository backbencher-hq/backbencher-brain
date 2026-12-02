/**
 * THE KEY SPACE OF `causeRulings`, PROVEN BY EXECUTION.
 *
 * Clause 3 asks that every cause carrying a count be ruled over THIS population with a run
 * falsifier. `clause3Check` looks a ruling up by the name it got from the EDGE:
 *   `e.claim.base` — the analyzer's own `baseBeyondRunScope` VALUE (an identifier like `Intl`).
 * The lane's declaration file keys its rulings by CLASS names
 *   (`imports_targets_outside_the_admitted_set`, `references_custom_property_declared_elsewhere`,
 *    `part_of_targets_naming_no_carried_file`).
 * Those two namespaces cannot intersect for any language whose causes are identifiers. So the
 * questions are: (1) does CSS declare ANY cause-carrying edge, and (2) does the gate's clause 3
 * therefore pass VACUOUSLY?
 */
import { readFileSync } from "node:fs"
import { clause3Check, loadCauseRulings, populationFingerprint } from "../../../../script/m14/incoming-gate"

const { rulings, source } = loadCauseRulings("css")
console.log(`ruling source: ${source}`)
console.log(`ruling NAMES in the file: ${Object.keys(rulings).join(" · ")}`)
for (const [k, v] of Object.entries(rulings)) {
  console.log(`  ${k}\n    population: ${v.population}\n    hasRunFalsifier: ${typeof v.falsifier?.run === "string" && v.falsifier.run.length > 0}`)
}

// The population this lane's CURRENT arm measured (from the arm log's own population line).
const fp = "parsed=1295/1295 admitted=1295 exts=css,less,sass index=no"
console.log(``)
console.log(`this run's fingerprint would be: ${fp}`)

// (1) An EMPTY cause map is what CSS actually reports, and clause 3 passes on it.
const emptyPass = clause3Check(new Map(), fp, rulings, source)
console.log(``)
console.log(`clause 3 with NO declared causes (CSS's actual state): ok=${emptyPass.ok} — "${emptyPass.detail}"`)

// (2) If CSS DID declare a cause named `<module>`, the ruling lookup would MISS.
const hypothetical = clause3Check(new Map([["dict", 1234]]), fp, rulings, source)
console.log(`clause 3 with ONE declared cause named "dict": ok=${hypothetical.ok}`)
for (const f of hypothetical.failures) console.log(`   ${f}`)

// (3) …and even the FINGERPRINT in the file is a different population.
const declaredPop = String((rulings as any)[Object.keys(rulings)[0]]?.population ?? "")
console.log(``)
console.log(`the file's stated population: ${declaredPop}`)
console.log(`matches this run's fingerprint: ${declaredPop === fp}`)

// (4) NEGATIVE CONTROL — the check CAN fail. A cause with no ruling must be refused.
const mustFail = clause3Check(new Map([["spinaround", 28]]), fp, rulings, source)
console.log(``)
console.log(`NEGATIVE CONTROL (an unruled cause must be REFUSED): ok=${mustFail.ok} ${mustFail.ok === false ? "PASS — the check can fail" : "FAIL — the check cannot fail"}`)
process.exit(mustFail.ok === false ? 0 : 5)
