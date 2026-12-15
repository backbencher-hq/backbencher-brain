# graphql — seven-criterion DONE audit (lead re-derivation)

Every number produced by the lead against the live store, not taken from a lane report.

```
edges 18,080 = resolved 14,114 + external 3,579 + by_design 379 + residual-policy 0 + GAP 8
coverage 78.1% RAW (every emitted edge) · 97.3% net of external (denominator 14,501, 3,579 set aside)
contract: closes    cross-check: agrees
```

## Criteria - **not 7 of 7** (criterion 4 PARTIAL on the arm clause; 1, 2, 3, 5, 6, 7 as recorded)

| # | criterion | evidence |
|---|---|---|
| 1 | contract closes on a **lead** re-run | `denominator.ts graphql` exit 0; buckets sum; both arms agree |
| 2 | coverage printed, every excluded file reasoned | **both** ratios on one line; every external row carries `externalReason`, every `by_design` row carries `bindingPolicy` |
| 3 | UNEXPLAINED = 0 or every row named | **GAP 8** - 8 rows inside deliberately-invalid `testdata/` fixtures, each named by `file:line`. |
| 4 | wrong-rate >=500 decided, 3 control arms | **PARTIAL** (measurement MET, arm clause NOT MET) | Measured: **5,496 decided · 0 wrong · 0.000%** — ARM 1 499 · ARM 2 4,995 · ARM 3 **2** (thin; disclosed). Under LEDGER D11 the measurement stands. Under D12 the PLAN's three control arms are the registry's *falsification* triad (plant-target repoint / plant-text blank evidence / control-open clean re-read), which `oracle-schema.ts` does not run — its three printed arms are measurement strata (plant-target / plant-plant / control-open). **Criterion 4 is PARTIAL on the arm clause**, not MET. |
| 5 | no regex added | 0 regex constructs added by this lane's fixes |
| 6 | mutant fails when the fix is reverted | falsifiers exit 0, each observed RED when reverted in its own commit |
| 7 | docs match the code | the page carries the measured state, including the RAW denominator first |

## Criterion 4 — the oracle

`validation/second-lanes/graphql/oracle-schema.ts` - a source-reading oracle sharing no code with the analyzer.

**Seven instrument corrections preceded this 0.000%, and SIX were the oracle's, not the analyzer's** - a
`target_external` key read on resolved rows, markdown rows in a schema population, Go stdlib types, GraphQL's
built-in scalars, valid schemas inside `testdata/`, `Query` declared in 21 files, and arguments read as fields.
Each one would have been published as an analyzer defect.

## The RAW ratio is quoted first on purpose

`resolved / (edges - external)` sets aside 3,579 rows; quoting only the net figure would describe a different
population than the 78.1% RAW number above. Both are printed on one line so neither can be quoted alone.
