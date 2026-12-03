/** DOES A DECLARATION WHOSE RULINGS COVER ONLY THE UNRESOLVED HALF PASS CLAUSE 3? Measured, not reasoned. */
import { clause3Check } from "../../../../script/m14/incoming-gate"
const fp = "parsed=6404/6404 admitted=6404 exts=php,phpt index=yes"
const run = { run: "npx tsx script/m14/incoming-gate.ts php php,phpt 0 --index --dump", wouldFail: "a row whose target IS declared in the reporting project" }
const rulings: any = { onlyUnresolved: { population: fp, count: 51120, falsifier: run } }
for (const residual of [51120, 30493 + 51120]) {
  const r = clause3Check(new Map(), fp, rulings, "probe", residual, 51120)
  console.log(`residual ${String(residual).padStart(6)} (rulings sum 51120): ok=${String(r.ok).padEnd(5)} ${r.detail.slice(0, 130)}`)
}
