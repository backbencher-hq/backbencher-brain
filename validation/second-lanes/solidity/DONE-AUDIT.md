# solidity — seven-criterion DONE audit (lead re-derivation)

Every number produced by the lead against the live store, not taken from a lane report.

```
edges 34,947 = resolved 23,619 + external 1,285 + by_design 9,990 + residual-policy 0 + GAP 53
coverage 67.6% RAW (every emitted edge) · 70.2% net of external (denominator 33,662, 1,285 set aside)
contract: closes    cross-check: agrees
```

## Criteria - **4 of 7 met · 1 partial · 2 not met**

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a **lead** re-run | ✅ MET | `denominator.ts solidity` exit 0; 34,947 = 23,619 + 1,285 + 9,990 + 0 + 53; both arms agree; POPULATION-NOT-QUOTABLE (GAP 53) |
| 2 | coverage printed, every excluded file reasoned | ❌ NOT MET | **both** ratios on one line (67.6% RAW / 70.2% net; `denominator.ts`, `c2-reason-check.mts`: external 1,285, **extWithReason 144**), but **1,141 of 1,285 external rows carry no `externalReason`** (1,033 no policy at all, 108 `bindingPolicy=refused-external-claim`). Evidence: `c2-unreasoned-externals.ts` / `C2-UNREASONED-EXTERNALS.txt` classifies all 1,141 (no write): 958 test-framework call + 38 test-framework base outside corpus (forge-std / halmos-cheatcodes / erc4626-tests are empty `lib/` submodules in this corpus), 54 UDVT `.wrap/.unwrap` built-ins, 17 address built-ins (`call/staticcall/delegatecall`), 2 `abi.encodeCall`, 4 `fv/harnesses` calls to functions defined only in `fv/diff/*.patch` (`fv/patched/` is absent), **52 refused rows whose target the project declares** (`IERC20`, `IAccessManager`, …), **16 test rows whose target the project declares** (`ClonesTest`, `TamperType`, `Execution`, …), 68 total naming a project declaration. No blanket reason was stamped: naming a project-declared target "external" is a refusal/publishing defect, not an out-of-corpus dependency. |
| 3 | UNEXPLAINED = 0 or every row named | ✅ MET (named) | live census (`p1-census.ts`, `P1-CENSUS-LIVE.txt`): GAP 53 = **51 `test-code`** (`metadata.isTestCode=1`, the indexer's test-file stamp; all 51 files import an out-of-corpus test framework) + **2 `address-builtin-code`** (`uses` of `code`, cited line literally `address(this).code.length`: `contracts/proxy/utils/Initializable.sol:118` and `contracts/token/ERC721/extensions/ERC721Consecutive.sol:145`); causes sum 53 -> CLOSES; **unexplained 0**, exit 0. The 2 address rows were fixed in code (dce56cf3a, awaiting re-index) so the store still reads GAP 53 and POPULATION-NOT-QUOTABLE. Any row whose cause could not be evidenced stays `unexplained` and the census exits 1. |
| 4 | wrong-rate >=500 decided, 3 control arms | ⚠️ PARTIAL | **measurement** 1,419 decided · 0 wrong · 0.000% (ARM 1 871 · ARM 2 450 · ARM 3 98); **arm clause NOT MET** under LEDGER D12: the oracle's arms are the measurement strata (plant-target / plant-plant / control-open), not the registry's falsification triad (plant-target / plant-text / control-open) the PLAN names. The 1,419/0/0.000% stands as a measurement. |
| 5 | no regex added | ❌ NOT MET | `bash script/m14/no-regex-gate.sh` exit 1: 6 regex literals in the 50 `real-*-analyzer.ts` (php 1 · r 1 · ruby 4), **0 in `real-solidity-analyzer.ts`**; `npx tsx script/m12/regex-census.ts --head`: 50 analyzers, 6 usages, none solidity; `npx tsx script/m60/solidity-zero-regex.ts` PASS (0 operations, 0 literals, 4/4 helpers) — but **the census only scans `real-*-analyzer.ts` and is blind to `src/ast/solidity-*.ts`**. The lane's fixes added **6 regex literals in those helpers**: 5 in `src/ast/solidity-remappings.ts` (9eb58894b: `:80` two `.replace(/…/)` comment strippers, `:94` `const re = /remappings…/g`, `:96` `.matchAll(/…/g)`, `:125` `.split(/\r?\n/)`) and 1 in `src/ast/solidity-external-declaration.ts` (`:113` `spec.replace(/^\.\//, "")`, 023881c9c). The analyzer file itself added 0; the helpers did not. |
| 6 | mutant fails when the fix is reverted | ✅ MET | falsifiers exit 0, each observed RED when reverted in its own commit |
| 7 | docs match the code | ✅ MET | page corrected 2026-12-15: coverage/partition, criterion-2 false claim removed, criterion-4 arms labelled as measurement strata (D12), criterion-5 and criterion-3 claims, RAW first |

## Criterion 4 — the oracle

`validation/second-lanes/solidity/oracle-solidity.ts` - a source-reading oracle sharing no code with the analyzer (solc is not installed).

`ARM 1 decomposition: 798 relative-spec · 73 remapped-spec`. **The 73 remapped rows were the whole of the
5.144% this oracle first reported.** Foundry's `remappings.txt` (`@openzeppelin/contracts/=contracts/`) was
honoured nowhere in the resolver; `src/ast/solidity-remappings.ts` now rewrites a specifier before the existence
test, and the same target files that bound 798/798 when written relatively now bind through a remapping. The
anti-laundering control holds: `forge-std`'s remap target holds 0 `.sol` on disk, so its 30 rows stay absent.

## Criterion 4 — the arms are measurement strata, not the PLAN's triad (LEDGER D12)

The oracle's own labels are `ARM 1 plant-target` (an in-corpus name must bind), `ARM 2 plant-plant` (a
required in-corpus declaration must bind) and `ARM 3 control-open` (an undeclared name must not bind).
Under LEDGER D12 the PLAN's three arm names are the registry's **falsification** triad — `plant-target`
(repoint an OK row), `plant-text` (blank the cited evidence line) and `control-open` (clean re-read). No
second-lanes oracle is falsified, so the arm clause is NOT MET in any lane; the wrong-rate is a
measurement (D11) and the 1,419 / 0 / 0.000% figure above stands as one.

## Criterion 2 — the 1,141 unreasoned external rows (NOT MET, evidence, no stamp)

```
npx tsx validation/second-lanes/instrument/denominator.ts <db> solidity          # 34,947 = 23,619 + 1,285 + 9,990 + 0 + 53; 67.6% RAW / 70.2% net
npx tsx validation/second-lanes/instrument/c2-reason-check.mts                   # solidity: external 1285, extWithReason 144, gap 53, gapUnexplained 53
npx tsx validation/second-lanes/solidity/c2-unreasoned-externals.ts <db>         # 1,141 rows -> 1,141 classified (CLOSES); writes nothing
```

By store (`c2-reason-check.mts`, per language): solidity external 1,285 of which 144 reasoned; the
remaining 1,141 are the not-MET population. The same store holds **136 further file-level rows**
(`source_symbol_id IS NULL`) that carry `isExternalTarget` and no `externalReason`: **all 136
typescript** (`hardhat.config.ts` and other `.ts` files), not solidity — counted separately, not folded
in. Store-wide the external-like bucket is 12,796 rows, 11,519 with `externalReason`, so the
unreasoned 1,277 store-wide = 1,141 solidity symbol-scoped + 136 typescript file-level.

The 1,141 were NOT stamped: 68 name a declaration the project itself holds and "external" is the wrong
predicate for them. The classification is in `C2-UNREASONED-EXTERNALS.txt`; the out-of-corpus classes
(958 + 38 + 4 = 1,000 rows) could take a scoped `externalReason` pass if the owner wants criterion 2
closed; the 141 built-in members (54 UDVT + 17 address + 2 `abi.encodeCall`) plus 68 project-declared
targets are publishing/refusal defects, not external dependencies.

## The RAW ratio is quoted first on purpose

`resolved / (edges - external)` sets aside 1,285 rows; quoting only the net figure would describe a different
population than the 67.6% RAW number above. Both are printed on one line so neither can be quoted alone.
