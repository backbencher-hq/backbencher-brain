import { clause3Check } from "../../../../script/m14/incoming-gate"
const fp = "parsed=6404/6404 admitted=6404 exts=php,phpt index=yes"
const residual = 100
// ARM 1: a ruling with the RIGHT population and NO falsifier at all.
const noFalsifier: any = { bareName: { population: fp, count: 100 } }
// ARM 2: a ruling with the right population and an EMPTY falsifier (hollow strings).
const emptyFalsifier: any = { bareName: { population: fp, count: 100, falsifier: { run: "", wouldFail: "" } } }
// ARM 3: a complete ruling — must be ACCEPTED.
const complete: any = { bareName: { population: fp, count: 100, falsifier: { run: "r", wouldFail: "w" } } }
// ARM 4: a ruling over a DIFFERENT population — must be REFUSED (this is clause 3's own bar).
const wrongPop: any = { bareName: { population: "parsed=1/1 admitted=1 exts=php,phpt index=no", count: 100, falsifier: { run: "r", wouldFail: "w" } } }
for (const [name, rulings] of [["no falsifier", noFalsifier], ["empty falsifier", emptyFalsifier], ["complete", complete], ["wrong population", wrongPop]] as const) {
  const r = clause3Check(new Map(), fp, rulings, "probe", residual, 100)
  console.log(`${(name as string).padEnd(18)} ok=${r.ok}  vacuous=${r.vacuous}  detail=${r.detail.slice(0, 90)}`)
}
