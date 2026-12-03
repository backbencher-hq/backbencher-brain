// NEGATIVE CONTROL FOR `verifyBindingClaim`. If a check cannot fail, it is not evidence.
import { verifyBindingClaim, classifyEdge } from "../script/m14/incoming-rule"
import { BINDING_SEP } from "../src/ast/types"

const empty = new Map<string, number>()
const kinds = new Map<string, Set<string>>()
const arms: [string, string][] = [
  ["A1 real local binding, declared",        `make${BINDING_SEP}inner`],
  ["A2 FABRICATED binding, declared nowhere",`make${BINDING_SEP}THIS_NAME_DOES_NOT_EXIST_ANYWHERE`],
  ["A3 fabricated with garbage segments",    `zzz_no_such_fn_9999${BINDING_SEP}x`],
  ["A4 plain name (control: should REFUTE)", `inner`],
  ["A5 separator with empty tail",           `make${BINDING_SEP}`],
]
console.log("arm".padEnd(42) + "verifyBindingClaim   classifyEdge(binding claim)")
for (const [name, tgt] of arms) {
  const v = verifyBindingClaim(tgt)
  const c = classifyEdge(empty, kinds, tgt, { kind: "binding" })
  console.log(name.padEnd(42) + String(v).padEnd(21) + String(c.outcome))
}
