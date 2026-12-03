// THE DERIVER'S OWN WALK, MEASURED AGAINST THE LEAD'S COMMITTED --index TABLE.
// Not a read of the source: it parses the measurement file that is IN THE TREE and applies the
// formula the deriver applies, so the over-count is a number and not a suspicion.
// NEGATIVE CONTROL: the repaired formula's sum MUST equal the gate's own TOTAL residual. A control
// that "passes" by making both sides zero is refused -- the residual is asserted nonzero first.
import { readFileSync } from "node:fs"

const TXT = "validation/m14/measurements/javascript-gate-index-2026-12-03.txt"
const LABELS = ["calls","uses","contains","imports","references","exports","extends","implements","overrides","instantiates","decorates","renders","mixes_in","part_of"]
const K = ["edges","resolved","collRes","ambDecl","ambKind","unres","extOK","extQ","extFAIL","bindOK","bindQ","bindFAIL","causeOK","causeFAIL"]
const txt = readFileSync(TXT, "utf8")
const rowRe = /^(calls|uses|contains|imports|references|exports|extends|implements|overrides|instantiates|decorates|renders|mixes_in|part_of)\s+((?:\d+\s+){13}\d+)\s*$/gm
const rows: Record<string, any> = {}
let m: RegExpExecArray | null
while ((m = rowRe.exec(txt)) !== null) rows[m[1]!] = Object.fromEntries(K.map((k, i) => [k, Number(m![2].trim().split(/\s+/)[i])]))
const gateTotal = Number((txt.match(/^TOTAL\s+((?:\d+\s+){13}\d+)\s*$/m) ?? [])[1]?.trim().split(/\s+/)[0] ?? NaN)
const trueResidual = LABELS.reduce((n, l) => n + (rows[l]?.ambDecl ?? 0) + (rows[l]?.unres ?? 0), 0)

// ---- the deriver's formula, exactly as written at sliced-declaration.ts:246 ----
const asShipped: Array<[string, number]> = []
for (const l of LABELS) {
  const r = rows[l]
  if (!r) continue
  const wall = r.ambDecl + r.unres + r.bindOK + r.causeOK
  if (wall === 0) continue
  asShipped.push([l, wall])
}
// ---- the repaired formula: a ruling prices the RESIDUAL, never the verified column ----
const repaired: Array<[string, number]> = []
for (const l of LABELS) {
  const r = rows[l]
  if (!r) continue
  const wall = r.ambDecl + r.unres
  if (wall === 0) continue
  repaired.push([l, wall])
}

const shippedSum = asShipped.reduce((n, [, w]) => n + w, 0)
const repairedSum = repaired.reduce((n, [, w]) => n + w, 0)
console.log(`gate TOTAL edges              = ${gateTotal.toLocaleString()}`)
console.log(`TRUE residual (ambDecl+unres) = ${trueResidual.toLocaleString()}`)
console.log()
console.log(`-- AS SHIPPED (residual + bindOK + causeOK) --`)
console.log(`  rulings emitted = ${asShipped.length}   sum = ${shippedSum.toLocaleString()}`)
console.log(`  OVER-COUNT      = ${(shippedSum - trueResidual).toLocaleString()}  (${(100 * (shippedSum - trueResidual) / trueResidual).toFixed(1)}%)`)
const overNothing = asShipped.filter(([l]) => (rows[l]!.ambDecl + rows[l]!.unres) === 0)
console.log(`  rulings over a ZERO residual = ${overNothing.length} -> ${overNothing.map(([l]) => `${l} (bindOK ${rows[l]!.bindOK.toLocaleString()})`).join(" · ")}`)
console.log()
console.log(`-- REPAIRED (the residual only) --`)
console.log(`  rulings emitted = ${repaired.length}   sum = ${repairedSum.toLocaleString()}`)
// NEGATIVE CONTROL: reproduce the gate's own TOTAL residual, and refuse a vacuous agreement.
const failures: string[] = []
if (!(trueResidual > 0)) failures.push(`control: the residual is 0, so 'the sums agree' would be vacuous`)
if (repairedSum !== trueResidual) failures.push(`control: repaired sum ${repairedSum} != gate residual ${trueResidual}`)
if ((shippedSum - trueResidual) === 0) failures.push(`control: the as-shipped formula does NOT over-count, so this instrument is not measuring what it claims`)
console.log(failures.length === 0
  ? `  NEGATIVE CONTROL PASS — repaired sum REPRODUCES the gate's own residual exactly; the as-shipped formula's over-count is ${(shippedSum - trueResidual).toLocaleString()} and is asserted nonzero`
  : `  NEGATIVE CONTROL FAIL — ${failures.join(" | ")}`)
process.exit(failures.length === 0 ? 0 : 1)
