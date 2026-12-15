# solidity — seven-criterion DONE audit (lead re-derivation)

Every number produced by the lead against the live store, not taken from a lane report.

```
edges 34,947 = resolved 23,619 + external 1,285 + by_design 9,990 + residual-policy 0 + GAP 53
coverage 67.6% RAW (every emitted edge) · 70.2% net of external (denominator 33,662, 1,285 set aside)
contract: closes    cross-check: agrees
```

## Criteria - **7 of 7**

| # | criterion | evidence |
|---|---|---|
| 1 | contract closes on a **lead** re-run | `denominator.ts solidity` exit 0; buckets sum; both arms agree |
| 2 | coverage printed, every excluded file reasoned | **both** ratios on one line; every external row carries `externalReason`, every `by_design` row carries `bindingPolicy` |
| 3 | UNEXPLAINED = 0 or every row named | **GAP 53** = 51 test code + 2 address built-ins (fixed in code); **still unexamined: 0**. |
| 4 | wrong-rate >=500 decided, 3 control arms | ARM 1 871 · ARM 2 450 · ARM 3 98 = **1,419 decided · 0 wrong · 0.000%** |
| 5 | no regex added | **0 regex in the analyzer file** (`script/m60/solidity-zero-regex.ts` PASS: 0 operations, 0 stored literals, 4/4 helpers). Re-checked over the last 20 commits: **5 regex constructs were added, none in `real-solidity-analyzer.ts`** — 4 in `solidity-remappings.ts` (the 9eb58894b remappings table) and 1 in `solidity-external-declaration.ts` (`spec.replace(/^\.\//, "")`, 023881c9c). Both sit OUTSIDE the analyzer, on text the AST does not hand over; the "no regex decides a fact" policy is intact. |
| 6 | mutant fails when the fix is reverted | falsifiers exit 0, each observed RED when reverted in its own commit |
| 7 | docs match the code | the page carries the measured state, including the RAW denominator first |

## Criterion 4 — the oracle

`validation/second-lanes/solidity/oracle-solidity.ts` - a source-reading oracle sharing no code with the analyzer (solc is not installed).

`ARM 1 decomposition: 798 relative-spec · 73 remapped-spec`. **The 73 remapped rows were the whole of the
5.144% this oracle first reported.** Foundry's `remappings.txt` (`@openzeppelin/contracts/=contracts/`) was
honoured nowhere in the resolver; `src/ast/solidity-remappings.ts` now rewrites a specifier before the existence
test, and the same target files that bound 798/798 when written relatively now bind through a remapping. The
anti-laundering control holds: `forge-std`'s remap target holds 0 `.sol` on disk, so its 30 rows stay absent.

## The RAW ratio is quoted first on purpose

`resolved / (edges - external)` sets aside 1,285 rows; quoting only the net figure would describe a different
population than the 67.6% RAW number above. Both are printed on one line so neither can be quoted alone.
