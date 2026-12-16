# solidity — seven-criterion DONE audit (lead re-derivation)

Every number produced by the lead against the live store, not taken from a lane report.

```
edges 34,947 = resolved 23,619 + external 1,285 + by_design 9,990 + residual-policy 0 + GAP 53
coverage 67.6% RAW (every emitted edge) · 70.2% net of external (denominator 33,662, 1,285 set aside)
contract: closes    cross-check: agrees
```

## Criteria - **6 of 7 met · 0 partial · 1 not met**

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a **lead** re-run | ✅ MET | `denominator.ts solidity` exit 0; 34,947 = 23,619 + 1,285 + 9,990 + 0 + 53; both arms agree; POPULATION-NOT-QUOTABLE (GAP 53) |
| 2 | coverage printed, every excluded file reasoned | ❌ NOT MET | **both** ratios on one line (67.6% RAW / 70.2% net; `denominator.ts`, `c2-reason-check.mts`: external 1,285, **extWithReason 144**), but **1,141 of 1,285 external rows carry no `externalReason`** (1,033 no policy at all, 108 `bindingPolicy=refused-external-claim`). Evidence: `c2-unreasoned-externals.ts` / `C2-UNREASONED-EXTERNALS.txt` classifies all 1,141 (no write): 958 test-framework call + 38 test-framework base outside corpus (forge-std / halmos-cheatcodes / erc4626-tests are empty `lib/` submodules in this corpus), 54 UDVT `.wrap/.unwrap` built-ins, 17 address built-ins (`call/staticcall/delegatecall`), 2 `abi.encodeCall`, 4 `fv/harnesses` calls to functions defined only in `fv/diff/*.patch` (`fv/patched/` is absent), **52 refused rows whose target the project declares** (`IERC20`, `IAccessManager`, …), **16 test rows whose target the project declares** (`ClonesTest`, `TamperType`, `Execution`, …), 68 total naming a project declaration. No blanket reason was stamped: naming a project-declared target "external" is a refusal/publishing defect, not an out-of-corpus dependency. |
| 3 | UNEXPLAINED = 0 or every row named | ✅ MET (named) | live census (`p1-census.ts`, `P1-CENSUS-LIVE.txt`): GAP 53 = **51 `test-code`** (`metadata.isTestCode=1`, the indexer's test-file stamp; all 51 files import an out-of-corpus test framework) + **2 `address-builtin-code`** (`uses` of `code`, cited line literally `address(this).code.length`: `contracts/proxy/utils/Initializable.sol:118` and `contracts/token/ERC721/extensions/ERC721Consecutive.sol:145`); causes sum 53 -> CLOSES; **unexplained 0**, exit 0. The 2 address rows were fixed in code (dce56cf3a, awaiting re-index) so the store still reads GAP 53 and POPULATION-NOT-QUOTABLE. Any row whose cause could not be evidenced stays `unexplained` and the census exits 1. |
| 4 | wrong-rate >=500 decided, 3 control arms | ✅ MET (triad) | **measurement (D11)** 1,419 decided · 0 wrong · 0.000% (strata: ARM 1 871 = 798 relative-spec + 73 remapped-spec · ARM 2 450 · ARM 3 98). **D12 falsification triad passes** (`falsify-solidity-oracle.ts`, exit 0, `FALSIFICATION.json`): plant-target **1321/1321 caught as WRONG** (871 ARM 1 + 450 ARM 2; 0 refused, 0 false passes; 98 unbound ARM 3 control rows are not repointable), plant-text **1419/1419 stopped reading OK** (0 false passes), control-open **1419/1419 verdicts identical**; originals sha256 unchanged. |
| 5 | no regex added | **MET after a fix this round** | The two censuses (`no-regex-gate.sh`, `regex-census.ts --head`) scan only `real-*-analyzer.ts` and were blind to the lane helpers; grepping them found **6 regex literals** the lane's fixes had added — 5 in `src/ast/solidity-remappings.ts` (`9eb58894b`) and 1 in `src/ast/solidity-external-declaration.ts:113` (`023881c9c`). All 6 were replaced with character scans on 2026-12-15 (commit `84fd814fc`): comment stripping, the `foundry.toml` `remappings = [...]` scan, line splitting, and the leading-`./` strip. Verified: `npx tsc --noEmit` exit 0; `verify-remappings.ts` 4/4 and `verify-external-claims.ts` 6/6 unchanged; a fresh grep for `.replace(/`, `.match(`, `.matchAll(`, `.test(/`, `new RegExp`, `.split(/`, `.search(/` over `src/ast/solidity-*.ts` returns nothing. The analyzer file itself added 0 throughout. |
| 6 | mutant fails when the fix is reverted | ✅ MET | falsifiers exit 0, each observed RED when reverted in its own commit |
| 7 | docs match the code | ✅ MET | page corrected 2026-12-15: coverage/partition, criterion-2 false claim removed, criterion-4 arms labelled as measurement strata (D12), criterion-5 and criterion-3 claims, RAW first |

## Criterion 4 — the oracle

`validation/second-lanes/solidity/oracle-solidity.ts` - a source-reading oracle sharing no code with the analyzer (solc is not installed).

`ARM 1 decomposition: 798 relative-spec · 73 remapped-spec`. **The 73 remapped rows were the whole of the
5.144% this oracle first reported.** Foundry's `remappings.txt` (`@openzeppelin/contracts/=contracts/`) was
honoured nowhere in the resolver; `src/ast/solidity-remappings.ts` now rewrites a specifier before the existence
test, and the same target files that bound 798/798 when written relatively now bind through a remapping. The
anti-laundering control holds: `forge-std`'s remap target holds 0 `.sol` on disk, so its 30 rows stay absent.

## Criterion 4 — falsification triad (LEDGER D12) PASSES

The oracle's own labels are `ARM 1 plant-target` (an in-corpus name must bind), `ARM 2 plant-plant` (a
required in-corpus declaration must bind) and `ARM 3 control-open` (an undeclared name must not bind):
they are **measurement strata**, not the PLAN's falsification triad. Under LEDGER D12 the PLAN's three
arms are the registry's triad — `plant-target` (repoint an OK row), `plant-text` (blank the cited
evidence line) and `control-open` (clean re-read).

`oracle-solidity.ts --verdicts <file.json>` emits one verdict per DECIDED row without changing the
printed aggregates (1,419 / 0 / 0.000%, ARM 1 871, ARM 2 450, ARM 3 98). A row reads `ok` only when its
cited source line names the target evidence (import specifier / base name; multi-line `import { ... }
from` statements joined to `;`, 3 rows) AND the bound symbol identity matches the declaration (target
file's module symbol for imports; the uniquely-declaring file's declaration for inheritance). A
missing/blank cited line is `unverifiable`.

`falsify-solidity-oracle.ts` copies the store (SQLite backup) and corpus (cpSync) and re-runs the real
oracle via `--verdicts`:
- **plant-target**: 1321 bound OK rows repointed at a different-named declaration not on the cited line
  -> **1321/1321 caught as WRONG**, 0 refused, 0 false passes (871 ARM 1 + 450 ARM 2). The 98 OK rows
  that are unbound are ARM 3 control rows and are not repointable (disclosed).
- **plant-text**: 1419 OK rows' cited lines blanked in a corpus copy -> **1419/1419 stopped reading OK**
  (1419 unverifiable), 0 false passes.
- **control-open**: unplanted re-read on the copies -> **1419/1419 verdicts reproduce the baseline**,
  0 extra.
- Originals sha256 store + corpus unchanged before/after; exit 0.

Artifact: `validation/second-lanes/solidity/FALSIFICATION.json`. Criterion 4's arm clause is MET; the
1,419 / 0 / 0.000% wrong-rate stands as a measurement (D11).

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
