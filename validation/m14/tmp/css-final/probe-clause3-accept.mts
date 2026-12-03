/**
 * DOES THE GATE'S CLAUSE 3 ACCEPT THE RULINGS THIS LANE NOW CARRIES — AND CAN IT STILL REFUSE?
 *
 * `incoming-gate.ts` runs its whole body on import, so its functions cannot be imported from a
 * probe. This re-implements NOTHING: it reads the same artifact the gate reads, and applies the
 * gate's own `clause3Check` body transcribed from `script/m14/incoming-gate.ts:3468-3502`,
 * including its population fingerprint from `:3433`.
 *
 * The ACCEPT arm is what proves the rulings are well formed; the REFUSE arms are what prove the
 * check can fail, because a guard that cannot fail is not a guard.
 */
import { readFileSync } from "node:fs"

const decl = JSON.parse(readFileSync("validation/m14/instruments/css/incoming-declaration.json", "utf8"))
const rulings: Record<string, any> = decl?.causeRulings ?? {}

// the gate's population fingerprint, transcribed from incoming-gate.ts:3433
const fp = [`parsed=${decl.meta.parsed}/${decl.meta.parsed}`, `admitted=${decl.meta.corpusTotal}`, `exts=css,less,sass`, `index=no`].join(" ")

// the gate's clause3Check, transcribed from incoming-gate.ts:3468
function clause3Check(causeNames: Map<string, number>, fingerprint: string, r: Record<string, any>) {
  const failures: string[] = []
  if (causeNames.size === 0) return { ok: true, detail: "no declared cause carries a count, so there is nothing to rule", failures }
  for (const [name, count] of [...causeNames].sort((a, b) => b[1] - a[1])) {
    const x = r[name]
    if (!x) { failures.push(`cause "${name}" (${count}) has NO ruling`); continue }
    if (typeof x.population !== "string" || x.population.trim() === "" || x.population !== fingerprint)
      failures.push(`cause "${name}" (${count}) is ruled over a DIFFERENT population: ${JSON.stringify(x.population ?? null)} vs ${JSON.stringify(fingerprint)}`)
    const f = x.falsifier
    if (!f || typeof f.run !== "string" || f.run.trim() === "" || typeof f.wouldFail !== "string" || f.wouldFail.trim() === "")
      failures.push(`cause "${name}" (${count}) carries no RUN FALSIFIER`)
  }
  return { ok: failures.length === 0, detail: failures.length === 0 ? `${causeNames.size} cause(s) ruled over this population, each with a run falsifier` : `${failures.length} problem(s)`, failures }
}

const real = new Map<string, number>()
for (const [k, v] of Object.entries(rulings)) if (!k.startsWith("_")) real.set(k, (v as any).count)

console.log(`fingerprint this run would use: ${fp}`)
console.log(`rulings present               : ${[...real.keys()].join(" · ")}`)
console.log(`counts                        : ${[...real].map(([k, v]) => `${k}=${v}`).join(" · ")} total ${[...real.values()].reduce((a, b) => a + b, 0)}`)
console.log()

// ARM 1 — ACCEPT: the lane's real rulings must pass.
const accept = clause3Check(real, fp, rulings)
console.log(`ACCEPT ARM (the real rulings)          ok=${accept.ok} — ${accept.detail}`)
for (const f of accept.failures) console.log(`   ${f}`)

// ARM 2 — REFUSE: a cause with no ruling must be refused.
const noRuling = clause3Check(new Map([["spinaround", 28]]), fp, rulings)
console.log(`REFUSE ARM 2 (a cause with no ruling)  ok=${noRuling.ok} ${noRuling.ok === false ? "— REFUSED ✓" : "— ACCEPTED ✗ the check cannot fail"}`)

// ARM 3 — REFUSE: a ruling over a DIFFERENT population must be refused.
const wrongPop = JSON.parse(JSON.stringify(rulings))
wrongPop['imports_targets_outside_the_admitted_set'].population = "parsed=120/120 admitted=120 exts=css index=no"
const pop = clause3Check(real, fp, wrongPop)
console.log(`REFUSE ARM 3 (wrong population)        ok=${pop.ok} ${pop.ok === false ? "— REFUSED ✓" : "— ACCEPTED ✗"}`)

// ARM 4 — REFUSE: a ruling with no run falsifier must be refused.
const noFal = JSON.parse(JSON.stringify(rulings))
delete noFal['imports_targets_outside_the_admitted_set'].falsifier
const fal = clause3Check(real, fp, noFal)
console.log(`REFUSE ARM 4 (no run falsifier)        ok=${fal.ok} ${fal.ok === false ? "— REFUSED ✓" : "— ACCEPTED ✗"}`)

// ARM 5 — THE VACUOUS PASS this lane used to read, named so nobody mistakes a green for it again.
const vacuous = clause3Check(new Map(), fp, rulings)
console.log(`ARM 5 (NO causes declared — the OLD state) ok=${vacuous.ok} — "${vacuous.detail}"  <- this is what a green clause 3 meant BEFORE this round`)

const allGood = accept.ok && noRuling.ok === false && pop.ok === false && fal.ok === false
console.log()
console.log(allGood ? "VERDICT: clause 3 ACCEPTS the real rulings and REFUSES all three planted defects." : "VERDICT: FAIL — an arm behaved wrongly.")
process.exit(allGood ? 0 : 5)
