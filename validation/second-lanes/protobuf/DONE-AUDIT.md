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
| 3 | UNEXPLAINED = 0 or every row named | **MET** (LEDGER D22) | **GAP 0** - no unaccounted rows. Per kind: contains 7,635/7,635 · references 1,433/1,433 · exports 4/4. |
| 4 | wrong-rate >=500 decided, 3 control arms | wrong-rate **946 decided · 0 wrong · 0.000%** over `pb-reference` (108 `.proto`), the corpus the store holds and the oracle's own default: ARM 1 80 · ARM 2 619 · ARM 3 247. The store contains 108 `.proto` files under `src/google/protobuf/` and none from `pb-googleapis`; running the same oracle over that OTHER corpus gives **348 decided / 80 wrong / 22.99%**, a different measurement of a different corpus and NOT this lane's number. **Falsification triad (D12), `falsify-protoc-free.ts` → `FALSIFICATION.json`: PASS** — plant-target **699/699 caught as WRONG** (0 refused, 0 false passes), plant-text **946/946 stopped reading OK** (0 false passes), control-open **946/946 verdicts identical**; all three arms fired (no D14 empty arm). **MET** (measurement per D11, does not require zero wrong; triad per D12). |
| 5 | no regex added | **MET after a fix this round** — the lane's helper `src/ast/protobuf-external-declaration.ts:73` (added in `9361ec798`) carried ONE regex literal, `.replace(/^\.\//, "")`, and the repository's regex census only globs `real-*-analyzer.ts`, so it was invisible to the census the audit relied on. Replaced with a string slice (`raw.startsWith("./") ? raw.slice(2) : raw`); `npx tsx validation/second-lanes/protobuf/oracle-protoc-free.ts` re-reads 946 decided / 0 wrong unchanged and `verify-feature-resolver.ts` stays 6/6. The analyzer itself carries 0 regex lines, and no other protobuf helper carries one. |
| 6 | mutant fails when the fix is reverted | **MET** — `verify-feature-import.ts` exit 0 (4/4: analyzer emits the shape flag `isFeatureImport` and makes **no** absence claim — the claim is the resolver's, per `9361ec798`) and `verify-feature-resolver.ts` exit 0 (6/6: an unresolvable feature import becomes external, an IN-CORPUS one is **declined**, non-feature and bound rows untouched, idempotent). History kept in the file: its first version (added in `9361ec798`) asserted the analyzer-level `isExternalTarget` claim, and was measured **RED 2/5** on 2026-12-15 against the code that had deliberately reverted that over-claim (the protoc-free oracle had caught 9 resolvable rows declared external); the falsifier was corrected to the current contract, not the code. |
| 7 | docs match the code | the page carries the measured state, including the RAW denominator first |

## Criterion 4 — the oracle

`validation/second-lanes/protobuf/oracle-protoc-free.ts` - a source-reading oracle sharing no code with the analyzer (`protoc` is not installed).

The oracle caught a defect in this lane's own fix before it shipped: a first attempt stamped
`isExternalTarget` on every `option`-modified feature import, and the oracle showed `cpp_options.proto`,
`cpp_features.proto` and `unittest_custom_options.proto` are **in the corpus** and were binding correctly —
**9 rows declared external while resolvable**. The claim moved from the analyzer (which sees one file and cannot
know what the corpus holds) to `src/ast/protobuf-external-declaration.ts`, a resolver pass with a refutation arm
that re-checks the file table on every run.

### Falsification triad (LEDGER D12) — `FALSIFICATION.json`

The oracle's three printed strata (ARM 1 plant-target / ARM 2 plant-plant / ARM 3 control-open) are measurement
strata, not the registry's falsification triad. `validation/second-lanes/protobuf/falsify-protoc-free.ts`
runs the triad on **copies** of the store and corpus (SQLite backup + `cpSync`, originals opened read-only and
sha256-checked unchanged) by re-running `oracle-protoc-free.ts` with `--verdicts` and recording one verdict per
decided row. To make both plants observable the oracle's verdict mode also verifies the bound symbol's identity
(ARM 1: file + package namespace; ARM 2: leaf, FQN and file) and the row's cited source line; the baseline
aggregates are unchanged (946 · 0 · 0.000%).

| arm | plant | n | result |
|---|---|---|---|
| plant-target | repoint OK bound rows at a differently-named declaration that does not occur on the cited line (store copy) | 699 | **699 caught as WRONG**, 0 refused, **0 false passes** |
| plant-text | blank the cited source line of every OK row (corpus copy) | 946 | **946 stopped reading OK**, 0 false passes |
| control-open | unplanted re-read on the copies | 946 | **946/946 verdicts identical**, 0 extra |

All three arms fired and passed (`pass: true`). Artifact: `validation/second-lanes/protobuf/FALSIFICATION.json`.
Re-derive: `npx tsx validation/second-lanes/protobuf/falsify-protoc-free.ts` (exit 0).

## The RAW ratio is quoted first on purpose

`resolved / (edges - external)` sets aside 10 rows; quoting only the net figure would describe a different
population than the 99.9% RAW number above. Both are printed on one line so neither can be quoted alone.
