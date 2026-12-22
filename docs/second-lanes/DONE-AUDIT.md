# DONE AUDIT — the seven criteria, per lane, as of 2026-12-15

The plan defines DONE as **seven criteria simultaneously per lane**. This is the lead's own audit against
that definition. Every figure below was re-run by the lead against the live store on 2026-12-15; the
per-lane `validation/second-lanes/<lane>/DONE-AUDIT.md` is the detailed authority, and `INDEX.md` is the
short index.

Legend: ✅ met and evidenced · ⚠️ partial (stated) · ❌ not met

## The rulings that changed this table

- **D11** — criterion 4 is a **measurement** (wrong-rate over ≥500 decided rows), not a zero-wrong bar.
- **D12** — the PLAN's "three control arms" are the registry's **falsification** triad (plant-target
  repoint / plant-text blank evidence / control-open clean re-read), not the measurement strata every
  second-lanes oracle prints (plant-target / plant-plant / control-open). No second-lanes oracle is
  falsified, so **criterion 4 is PARTIAL on the arm clause in all ten lanes** until each oracle is
  falsified (or the owner rules the strata reading).
- **D14** — an arm that is implemented but structurally inapplicable is not a wrong answer: erlang's store
  ARM 1 has 0 decided rows because no `.hrl` carries a file-identity symbol (`ABSENT, not wrong`).

## The table

| # | criterion | protobuf | graphql | solidity | lua | php | clojure | erlang | julia | objective-c | scala |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | contract closes on a LEAD re-run | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 2 | COVERAGE printed, every excluded file reasoned | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 3 | UNEXPLAINED = 0 or every row named | ✅ 0 | ✅ 8 named | ✅ 53 named | ✅ 0 | ✅ 0 | ✅ 0 | ✅ 0 (split 7,579 + 14 + 8) | ❌ 7,855 | ✅ 0 | ✅ 0 |
| 4 | wrong-rate on ≥500 DECIDED, 3 control arms | ✅ 946/0 + triad PASS | ✅ 5,496/0 + triad PASS | ✅ 1,419/0 + triad PASS | ✅ 963/41 + triad PASS | ✅ 9,204/7,089 + triad PASS | ✅ 3,843/2,797 + triad PASS | ✅ 8,716/73 + triad PASS | ✅ 17,648/103 + triad PASS | ❌ header-only oracle, one edge class, reads no store | ⚠️ meas ✅ / arm ❌ |
| 5 | no regex added (R1) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 6 | a mutant that fails when the fix is reverted | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 7 | `docs/analyzers/<l>.md` matches the code | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

**Seven lanes are 7/7: protobuf, lua, graphql, clojure, php, scala and erlang** — each carries a genuine D12 falsification
triad (LEDGER D15–D19, D25, D27: protobuf 699/699 + 946/946 + 946/946; lua 356/356 + 922/922 + 963/963; graphql
5,494/5,494 + 5,496/5,496 + 5,496/5,496; clojure 579/579 + 1,046/1,046 + 3,843/3,843; php 592/592 +
2,115/2,115 + 9,204/9,204; scala 12,811/12,811 + 14,781/14,781 + 16,367/16,367; erlang 1,055/1,055 +
8,585/8,585 + 8,600/8,600; all lead re-run). **julia is 6/7** (crit 4 **MET** via the D12 triad, D26:
plant-target 17,541/17,541 caught as WRONG, plant-text 17,541/17,541 stopped reading OK, control-open
17,648/17,648 identical, originals unchanged, measurement 17,648 / 103 / 0.584%; crit 3 NOT MET — 7,855
unexplained). **solidity is 6/7** (crit 4 MET via the D12 triad, D20; crit 3 and 5 MET after the census and
helper-regex fixes; crit 2 NOT MET — 1,141 of 1,285 external rows unreasoned, 68 naming a project-declared
target). **objective-c is 6/7 with criterion 4 NOT MET** (clang header oracle covers one edge class, emits no
per-row verdict and reads no store, so the D12 triad cannot fire — recorded NOT MET rather than faked).
**scala is 7/7** (crit 4 MET: 16,367 decided / 1,586 wrong / 9.690% is a measurement and the D12 falsification
triad passes, D25; the 182 wrongly bound rows remain open defect 4). **erlang is 7/7** (crit 4 MET under D27:
strict baseline 8,716 decided / 73 wrong / 0.838% + triad PASS; crit 3 MET after the remote-call split
7,579 + 14 + 8, GAP 9,190, unexplained 0; ARM 1 ABSENT per D14; 22 non-module-absent rows named as open defects).
**7 of 10 meet all seven criteria.**

## The live partition (lead re-run, `validation/second-lanes/DENOMINATOR-SWEEP-2026-12-15.txt`)

```
protobuf     edges   9,162 =  9,152 +    10 +      0 + 0 +      0   RAW  99.9% · net 100.0%   QUOTABLE
graphql      edges  18,080 = 14,114 + 3,579 +    379 + 0 +      8   RAW  78.1% · net  97.3%
solidity     edges  34,947 = 23,619 + 1,285 +  9,990 + 0 +     53   RAW  67.6% · net  70.2%
lua          edges   8,379 =  5,372 + 1,038 +    594 + 0 +  1,375   RAW  64.1% · net  73.2%
php          edges 155,662 = 65,472 + 9,084 + 64,507 + 0 + 16,599   RAW  42.1% · net  44.7%
clojure      edges  42,602 = 23,105 +15,408 +  3,783 + 0 +    306   RAW  54.2% · net  85.0%
erlang       edges  36,560 = 17,677 + 2,243 +  7,450 + 0 +  9,190   RAW  48.4% · net  51.5%
julia        edges 242,181 =171,216 + 4,718 + 51,921 + 5 + 14,321   RAW  70.7% · net  72.1%
objective-c  edges   8,103 =  2,660 +   186 +  2,644 + 0 +  2,613   RAW  32.8% · net  33.6%
scala        edges 912,818 =842,216 +17,024 +      0 + 0 + 53,578   RAW  92.3% · net  94.0%
```

Every contract closes and both arms agree. `DENOMINATOR-SWEEP-2026-12-15.txt` carries the full output.

## Per-lane criterion-4 measurement (D11)

The measurement is real in every lane that has a store; the arm clause (D12) is what makes criterion 4
PARTIAL rather than MET.

| lane | decided | wrong | wrong-rate | oracle | note |
|---|---:|---:|---:|---|---|
| protobuf | 946 | 0 | 0.000% | `oracle-protoc-free.ts` | over `pb-reference` (the corpus the store holds) |
| graphql | 5,496 | 0 | 0.000% | `oracle-schema.ts` | ARM 3 only **2** decided — thin, disclosed |
| solidity | 1,419 | 0 | 0.000% | `oracle-solidity.ts` | ARM 1 871 · ARM 2 450 · ARM 3 98 |
| lua | 963 | 41 | 4.258% | `oracle-lua.ts` | ARM 1 146/36 · ARM 2 808/2 · ARM 3 9/3 |
| php | 9,204 | 7,089 | 77.021% | `oracle-php.ts` | all 7,089 wrong are r1-withdrawn refusals, 0 genuine mis-binds; ARM 3 0 wrong |
| clojure | 3,843 | 2,797 | 72.782% | `oracle-clojure.ts` | ARM 3 control-open 467 decided, 0 wrong |
| erlang | 8,716 | 73 | 0.838% | `oracle-erlang-store.ts` | ARM 1 **0 decided — ABSENT, not wrong** (D14); ARM 2 1,132 decided (73 not bound: 15 row-unbound + 58 no-row = 25 off-line + 33 absent) · ARM 3 7,584/0 · ARM 4 1; corpus oracle reads 14,365/33/0.230% — different population, both disclosed. **Corrected twice**: 14,187/0.324% (withdrawn rows counted in the denominator despite the oracle's own contract; lead fix `4cd82f546` → 8,709/46/0.528%) then strict same-line+signature mapping `cc681baba` → 8,716/73/0.838% (the old file-wide fallback made 1 false WRONG + 5 false OKs); D12 triad PASS (D27) |
| julia | 17,648 | 103 | 0.584% | `oracle-julia-store.ts` | ARM 1 749/1 · ARM 2 16,742/92 · ARM 3 157/10 · ARM 4 566 |
| objective-c | 867 | 0 | 0.000% | `script/second-lanes/objc-oracle.sh` | **header-dependency resolution only** (clang `-fsyntax-only`) — ONE edge class, no triad, only 214 of 867 rows from this store (below the ≥500 floor), so criterion 4 is NOT MET under D21 |
| scala | 16,367 | 1,586 | 9.690% | `oracle-scala.ts` | post-p5 on the store of record; ARM 1 2,018 (1,379 not bound · 1 wrong file) · ARM 2 12,197 (24 missed) · ARM 3 2,152 (**182 wrongly bound**) · ARM 4 0 (was 888). Measurement MET (D11); D12 arm clause NOT MET (D21 PARTIAL) |

## The lane-specific re-openings (lead-measured)

- **solidity — 6 of 7 met, criterion 2 NOT MET only (refreshed 2026-12-15).**
  Criterion 2: of 1,285 solidity external rows only **144** carry `externalReason`; 1,141 are unreasoned
  (classified by evidence — 958 test-framework calls, 38 test-framework bases, 54 UDVT wrap/unwrap, 17
  address built-ins, 2 ABI, 4 fv-harness — and **68 of the 1,141 name a declaration the project itself
  declares**, so a blanket `externalReason` would paper over a publishing defect; no stamp written).
  Criterion 3 is **MET**: the live census closes GAP 53 = **51 `test-code`** (`metadata.isTestCode=1`) +
  **2 `address-builtin-code`** (`address(this).code.length`), `unexplained 0` (lead re-ran `p1-census.ts`). Criterion 5 is **MET after a fix this round**: the lane's helper files had 6 regex literals the `real-*-analyzer.ts` censuses cannot see — 5 in `src/ast/solidity-remappings.ts` (`ce46d60e2`) and 1 in `src/ast/solidity-external-declaration.ts:113` (`8f42cbc3d`) — all replaced with character scans (`fea4271ff`); the analyzer file itself is 0 and a fresh lead scan of `src/ast/solidity-*.ts` returns 0. Criterion 4 is **MET**: measurement 1,419 / 0 / 0.000% and the D12 falsification triad PASS (`falsify-solidity-oracle.ts`, D20).
- **julia — 6 of 7 MET · crit 4 MET (D26) · crit 3 NOT MET (refreshed 2026-12-15, `c7cb26d54`, `d012b4da5`).** The page
  is rewritten with the live store numbers (242,181 = 171,216 + 4,718 + 51,921 + 5 + 14,321; 70.7% RAW /
  72.1% net; "never been indexed" removed). Criterion 4 re-run on the live store after the 11:16 re-index:
  **17,648 decided · 103 wrong · 0.584%** (ARM 1 749/1 · ARM 2 16,742/92 · ARM 3 157/10 · **ARM 4 566**
  `strict-absent-restored-r2` binds to `typeof` 307 / `rethrow` 252 / `hasfield` 7, disclosed, not scored;
  was 104 / 0.589% / ARM 4 0 at the 05:08 artifact). **Criterion 4 is MET under D21/D26**: the D12
  falsification triad passes (`falsify-julia-oracle.ts`, exit 0, `validation/second-lanes/julia/FALSIFICATION.json`;
  lead re-ran it: plant-target **17,541/17,541 caught as WRONG** (748 ARM1 + 16,646 ARM2 + 147 ARM3),
  plant-text **17,541/17,541 stopped reading OK** (0 false passes), control-open **17,648/17,648 verdicts
  identical**; originals sha256 unchanged; baseline aggregates unchanged). Criterion 2 is MET with 5 residual-policy rows. Criterion 3 is **NOT MET**: the census closes
  `GAP 14,321 = 10,447 symbol-scoped + 3,874 file-level` and causes sum to 14,321, but **7,855 rows
  (54.9%) are `unexplained`**; named causes are 6,466 (member-of-receiver 3,771 · foreign-c-symbol
  1,526 · module-qualified-reference 588 · macro-call 257 · supertype-outside-project 238 ·
  type-parameter 81 · owner-member-key-unbound 5); 0 of 7,855 target names exist in `brain_symbol`.
  Criterion 2 is MET with 5 residual-policy rows (`calls-in-command-substitution-to-variable`, an
  unregistered policy — a taxonomy gap named in `criterion2-residual-policy.md`). Criterion 7 is
  **MET** (page rewritten against the live store).
- **erlang — 7 of 7 MET (criterion 4 closed by D27, `8,709` -> `8,716`).** The page
  quoted the pre-2026-12-15 04:03 re-index figures (36,560 = 17,965 + 198 + 7,481 + 10,916;
  49.1%/49.4%); the live partition is 17,677 + 2,243 + 7,450 + 0 + 9,190 (48.4%/51.5%) and the page now
  carries it. Criterion 3 closes: live census causes sum 9,190; the `remote-call-module-qualified`
  bucket is split by corpus facts (`362ade409`) into **7,579 module-absent + 14 corpus-declared-resolver-miss
  + 8 corpus-module-lacks-declaration** (sum 7,601, agreeing with p2), plus macro-undeclared-not-predefined
  786 · type-reference-undeclared 483 · bare-name-undeclared 299 · record-shape-undeclared 21, **unexplained 0**;
  the 22 non-module-absent rows are named open defects. Criterion 4 is **MET**: store oracle **8,716 decided /
  73 wrong / 0.838%** (ARM 1 **0 decided — ABSENT** per D14; ARM 2 1,132 decided = 73 not bound [15 row-unbound
+ 58 no-row = 25 off-line + 33 absent], 0 wrong target; ARM 3 7,584/0; ARM 4 1; WITHDRAWN 5,456 held out;
the corpus oracle reads 14,365/33/0.230% over a different population). Baseline moved twice, both recorded:
14,187/0.324% (withdrawn rows counted despite the oracle's contract; lead fix `4cd82f546` -> 8,709/46/0.528%)
then strict same-line+signature mapping `cc681baba` -> 8,716/73/0.838% (the file-wide fallback made 1 false
WRONG at `r3_hex_api.erl:103` + 5 false OKs). **D12 triad PASS** (`falsify-erlang-oracle.ts`, exit 0,
`FALSIFICATION.json`): plant-target 1,055/1,055 caught, plant-text 8,585/8,585 stopped, control-open
8,600/8,600 identical, originals sha256 unchanged; 7,530 unbound ARM 3 rows disclosed as plant-text-only.
- **objective-c — criterion 4 only (page and audit refreshed 2026-12-15, `ce0c14104`, `f846c8ee0`).**
  Criterion 4 is **NOT MET** under D21: of the 867 combined decided rows only **214** come from this
  store (afnetworking; below the ≥500 floor), the oracle covers header resolution only (ONE edge class),
  emits no per-row verdict and reads no store, so no D12 triad is possible. Criterion 3: the live census closes GAP 2,613 (symbol-scoped 2,270 +
  file-level 343) with 10 live causes summing to 2,613 (message-send-dynamic-dispatch 1,247 ·
  c-callee-not-in-unit 667 · value-read-scope-inference 187 · include-target-not-in-project 146 ·
  quoted-include-unbound 121 · system-include-not-flagged-external 76 ·
  superclass-or-protocol-outside-project 60 · allocator-receiver-unchecked 57 ·
  override-first-parent-guess 38 · field-invocation-kind-unknown 14). Criterion 7 now live: 32.8% RAW /
  33.6% net; external 186 all `objc-system-framework`; the self-contradictory "7 of 7" vs "Criterion 2
  is PARTIAL" header is removed.
- **scala — 7 of 7, criterion 4 MET (D25).** 16,367 decided · 1,586 wrong · 9.690% post-p5 is a measured
  wrong-rate over the store's own rows (measurement MET; the zero-wrong bar was withdrawn by D11), and the
  D12 falsification triad now passes (`falsify-scala-oracle.ts` exit 0, lead re-run): plant-target
  12,811/12,811 caught as WRONG (1,970 unbound OK ARM 3 rows plant-text-only, disclosed), plant-text
  14,781/14,781 stopped reading OK, control-open 16,367/16,367 identical, originals sha256 unchanged,
  baseline unchanged. **182 rows are wrongly bound** — a real open defect (defect 4, the resolver arm),
  not a missing measurement. Defect 5 is CLOSED on the store of record (ARM 4 888 -> 0, bound rows
  870,533 unchanged, 0 scala bound-and-external on re-check).
- **protobuf** — row 4's verdict token is being made explicit; measurement 946/0 over `pb-reference`.

## What is complete and durable

- **Criterion 1** (contract closes) holds in all ten lanes, on lead re-runs, with both arms agreeing.
- **Criterion 6** (a mutant fails when reverted) holds in all ten lanes where a fix landed; the falsifiers
  exit 0 restored and were observed RED on revert.
- **Criterion 5** (no regex added) now holds in **all ten** lanes after two helper-file fixes this
  round: php `real-php-analyzer.ts:4180` (`c73913ade`) and solidity's six helper literals
  (`fea4271ff`). The `no-regex-gate.sh` and regex census scan only `real-*-analyzer.ts`, so helper
  literals were invisible until grepped; the census was regenerated at HEAD (`643ebffe8`: 6 -> 5).
- **Criterion 3** closes to 0 unexplained in protobuf (0), graphql (8 named fixture rows), lua (own
  committed census, 10 classes), php (12 causes), clojure (5 causes), solidity (live census 53 = 51
  test-code + 2 address-built-in), scala (41 causes), objective-c (live causes sum 2,613); open in julia
  (7,855).
- **Criterion 2** holds in nine lanes (every external row reasoned, every by_design row carries a policy)
  and fails in solidity (1,141 of 1,285 external unreasoned).
- **Criterion 5** holds in nine lanes (solidity's lane helpers carry 6 regex literals the two censuses
  cannot see; php's regression was fixed this round).

## What would move the table

1. **Give each oracle a falsification triad (D12)** — plant-target / plant-text / control-open on a copy
   of store+corpus, per `validation/solidity-lane/falsify_solidity_checker.py`. That is the only way
   criterion 4's arm clause closes; a measurement alone is not the PLAN's criterion. **protobuf (D15),
   lua (D16), graphql (D17), clojure (D18), php (D19), solidity (D20), scala (D25), julia (D26) and
   erlang (D27) now have it; objective-c's oracle reads no store and emits no per-row verdict, so no
   triad is possible without a new store-binding oracle.**
2. **solidity criterion 2** — the 1,141 unreasoned external rows are classified by evidence, but **68 of
   them name a declaration the project itself declares**; that is a refusal/publishing defect, so no
   blanket `externalReason` was stamped. Closing it needs a scoped fix or an owner decision on the
   class-level stamp.
3. **julia criterion 3** — assign the 7,855 unexplained rows named causes backed by committed evidence, or
   record criterion 3 NOT MET; rewrite the page (it says "never indexed" while the store exists).
4. **erlang criterion 4 — CLOSED (D27).** Triad PASS on the store oracle: plant-target 1,055/1,055,
   plant-text 8,585/8,585, control-open 8,600/8,600; ARM 1 remains population-ABSENT (D14); erlang is 7/7.
5. **objective-c criterion 4** — a store-binding oracle that reads `brain_relationship` and covers ≥500
   decided rows from this store (currently 214 header rows from one edge class), then a D12 triad.
6. **scala defect 4** — the resolver arm to resolve the 182 wrongly bound rows; the D12 triad is in
   place (D25) so this is now an open defect on a 7/7 lane, not a criterion gap.
