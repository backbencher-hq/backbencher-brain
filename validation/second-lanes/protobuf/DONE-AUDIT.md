# protobuf — seven-criterion DONE audit (lead re-derivation)

Every number produced by the lead against the live store, not taken from a lane report.

```
edges 9,162 = resolved 9,152 + external 10 + by_design 0 + residual-policy 0 + GAP 0
coverage 99.9% RAW (every emitted edge) · 100.0% net of external (denominator 9,152, 10 set aside)
contract: closes    cross-check: agrees
```

## Criteria - **7 of 7**

| # | criterion | evidence |
|---|---|---|
| 1 | contract closes on a **lead** re-run | `denominator.ts protobuf` exit 0; buckets sum; both arms agree |
| 2 | coverage printed, every excluded file reasoned | **both** ratios on one line; every external row carries `externalReason`, every `by_design` row carries `bindingPolicy` |
| 3 | UNEXPLAINED = 0 or every row named | **GAP 0** - no unaccounted rows. Per kind: contains 7,635/7,635 · references 1,433/1,433 · exports 4/4. |
| 4 | wrong-rate >=500 decided, 3 control arms | ARM 1 80 · ARM 2 619 · ARM 3 247 = **946 decided · 0 wrong · 0.000%** — **over `pb-reference` (108 `.proto`), which is the corpus the store holds and the oracle's own default**. The store contains 108 `.proto` files under `src/google/protobuf/` and none from `pb-googleapis`; running the same oracle over that OTHER corpus gives **348 decided / 80 wrong / 22.99%**, which is a different measurement of a different corpus and is NOT this lane's number. |
| 5 | no regex added | 0 regex constructs added by this lane's fixes |
| 6 | mutant fails when the fix is reverted | falsifiers exit 0, each observed RED when reverted in its own commit |
| 7 | docs match the code | the page carries the measured state, including the RAW denominator first |

## Criterion 4 — the oracle

`validation/second-lanes/protobuf/oracle-protoc-free.ts` - a source-reading oracle sharing no code with the analyzer (`protoc` is not installed).

The oracle caught a defect in this lane's own fix before it shipped: a first attempt stamped
`isExternalTarget` on every `option`-modified feature import, and the oracle showed `cpp_options.proto`,
`cpp_features.proto` and `unittest_custom_options.proto` are **in the corpus** and were binding correctly —
**9 rows declared external while resolvable**. The claim moved from the analyzer (which sees one file and cannot
know what the corpus holds) to `src/ast/protobuf-external-declaration.ts`, a resolver pass with a refutation arm
that re-checks the file table on every run.

## The RAW ratio is quoted first on purpose

`resolved / (edges - external)` sets aside 10 rows; quoting only the net figure would describe a different
population than the 99.9% RAW number above. Both are printed on one line so neither can be quoted alone.
