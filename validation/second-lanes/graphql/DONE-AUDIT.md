# graphql — seven-criterion DONE audit (lead re-derivation)

Every number produced by the lead against the live store, not taken from a lane report.

```
edges 18,080 = resolved 14,114 + external 3,579 + by_design 379 + residual-policy 0 + GAP 8
coverage 78.1% RAW (every emitted edge) · 97.3% net of external (denominator 14,501, 3,579 set aside)
contract: closes    cross-check: agrees
```

## Criteria - **7 of 7** (criterion 4 now MET: measurement per D11, falsification triad per D12)

| # | criterion | evidence |
|---|---|---|
| 1 | contract closes on a **lead** re-run | `denominator.ts graphql` exit 0; buckets sum; both arms agree |
| 2 | coverage printed, every excluded file reasoned | **both** ratios on one line; every external row carries `externalReason`, every `by_design` row carries `bindingPolicy` |
| 3 | UNEXPLAINED = 0 or every row named | **MET** (LEDGER D22) | **GAP 8** - 8 rows inside deliberately-invalid `testdata/` fixtures, each named by `file:line`; 8 of 8 in `testdata/`, 0 schemas (`p1-unexplained.ts` exit 0). |
| 4 | wrong-rate >=500 decided, 3 control arms | **MET** | Measured: **5,496 decided · 0 wrong · 0.000%** (D11) — ARM 1 499 · ARM 2 4,995 · ARM 3 **2** (thin; disclosed). **Falsification triad (D12), `falsify-schema.ts` → `FALSIFICATION.json`: PASS** — plant-target **5,494/5,494 caught as WRONG** (0 refused, 0 false passes; 2 ARM 3 rows unbound so not repointable, named), plant-text **5,496/5,496 stopped reading OK** (0 false passes), control-open **5,496/5,496 verdicts identical**; all three arms fired (no D14 empty arm). **MET** (measurement per D11, does not require zero wrong; triad per D12). |
| 5 | no regex added | **MET** (LEDGER D23) | 0 regex constructs added by this lane's fixes; 0 regex literals in `real-graphql-analyzer.ts` and its lane helpers at HEAD (lead scan) |
| 6 | mutant fails when the fix is reverted | **MET** — the two lane fixes carry their own revert record: `6dcbe00f8` ("with this change reverted the same reconciliation reports 0 flips and 4,092 still unresolved") and `9c1e3c634` ("with the change reverted and dist rebuilt, the same index reports 166 external, 0 @deprecated/__typename claimed, and 52 cross-file field_selection bindings. Restored, it reports 179 / 11 / 2 / 5"). Plus `npx tsx script/m14/mutate-analyzer.ts --lang graphql` (lead re-run, 2026-12-15): **3/3 mutants CAUGHT** — drop-imports (0→2 failures), implements-labelled-extends (0→3), drop-exports (0→2) |
| 7 | docs match the code | the page carries the measured state, including the RAW denominator first |

## Criterion 4 — the oracle

`validation/second-lanes/graphql/oracle-schema.ts` - a source-reading oracle sharing no code with the analyzer.

**Seven instrument corrections preceded this 0.000%, and SIX were the oracle's, not the analyzer's** - a
`target_external` key read on resolved rows, markdown rows in a schema population, Go stdlib types, GraphQL's
built-in scalars, valid schemas inside `testdata/`, `Query` declared in 21 files, and arguments read as fields.
Each one would have been published as an analyzer defect.

### Falsification triad (LEDGER D12) — `FALSIFICATION.json`

The oracle's three printed strata (ARM 1 plant-target / ARM 2 plant-plant / ARM 3 control-open) are measurement
strata, not the registry's falsification triad. `validation/second-lanes/graphql/falsify-schema.ts` runs the triad
on **copies** of the store and corpus (SQLite backup + `cpSync`, originals opened read-only and sha256-checked
unchanged) by re-running `oracle-schema.ts` with `--verdicts` and recording one verdict per decided row. To make
both plants observable, the oracle's verdict mode also verifies the bound symbol's identity (ARM 1: a declaration
of that type name in a corpus document; ARM 2: the field child owned by that type's declaration in the same
document) and that the row's cited source line names the type/field (read from the corpus via
`brain_file.relative_path` + `line_number`, falling back to `source_external`); a missing/blank line is
UNVERIFIABLE. The baseline aggregates are unchanged: **5,496 decided / 0 wrong / 0.000%**.

```
baseline    : 0 WRONG of 5496 decided (0.0000%), 5496 verdicts emitted
control-open: 5496/5496 verdicts reproduce exactly, 0 extra  -> PASS
plant-text  : 5496/5496 stopped reading OK (0 false passes)   -> PASS
plant-target: 5494/5494 caught as WRONG (0 refused, 0 false passes; 2 skipped: unbound ARM 3 rows) -> PASS
originals   : store and corpus sha256 unchanged -> PASS
FALSIFICATION: PASS (target=PASS, text=PASS, control=PASS), exit 0
```

The 2 plant-target skips are the two ARM 3 control rows (correctly `target_symbol_id IS NULL`, nothing to
repoint); the arm is disclosed with its exact n rather than counted as 5,496. The thin ARM 3 stratum (**2
decided**) is unchanged and disclosed here as before.

## The RAW ratio is quoted first on purpose

`resolved / (edges - external)` sets aside 3,579 rows; quoting only the net figure would describe a different
population than the 78.1% RAW number above. Both are printed on one line so neither can be quoted alone.
