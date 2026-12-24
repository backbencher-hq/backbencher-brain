# Second lanes — where everything lives

A short index for the ten assigned analyzers. **The per-lane `DONE-AUDIT.md` is the authority**; anything in this
file can go stale and the audits are re-derived from a store.

## The seven criteria

1. **Contract closes on a lead re-run** — `denominator.ts` exits 0, buckets sum, both arms agree.
2. **Coverage printed, every excluded file reasoned** — RAW **and** net-of-external ratios on one line.
3. **UNEXPLAINED = 0, or every remaining row named** — each gap row has a name and a mechanism.
4. **Wrong-rate on ≥500 decided rows, three control arms** — a source-reading oracle that shares no code. LEDGER D11/D12: the three arms the PLAN names are the registry's *falsification* triad (plant-target repoint / plant-text blank evidence / control-open clean re-read); an oracle's measurement strata (plant-target / plant-plant / control-open) are not it, so criterion 4 is **PARTIAL** on the arm clause in every lane until the oracle is falsified.
5. **No regex added** — the fix adds no regex construct.
6. **A mutant fails when the fix is reverted** — falsifier observed RED on revert, GREEN on restore.
7. **Docs match the code** — `docs/analyzers/<lang>.md` carries the measured state, not an earlier claim.

## Status

**Seven lanes are 7/7 on the PLAN's own standard: protobuf, lua, graphql, clojure, php, scala and erlang** — each with a lead-re-run D12 falsification triad (D15–D19, D25, D27). **julia is 6/7**: criterion 4 **MET** via the D12 triad (D26: plant-target 17,541/17,541, plant-text 17,541/17,541, control-open 17,648/17,648; lead re-ran it, exit 0) and only criterion 3 NOT MET (7,855 unexplained). **solidity is 6/7** (crit 4 MET via D20 triad: plant-target 1,321/1,321, plant-text 1,419/1,419, control-open 1,419/1,419; crit 2 NOT MET: 1,141 of 1,285 external rows unreasoned, 68 naming a project-declared target). **objective-c is 6/7 with criterion 4 NOT MET** (D21 store floor: only 214 of 867 decided rows from this store). The uniform rules are LEDGER D21 (crit 4), D22 (crit 3), D23 (crit 5), D24 (crit 2); every number is lead-measured, not an audit's own claim.

| analyzer | criteria (2026-12-15) | audit |
|---|---|---|
| protobuf | **7/7** (crit 4: 946 decided / 0 wrong + falsification triad PASS; crit 5 fixed a helper regex the census cannot see) | `validation/second-lanes/protobuf/DONE-AUDIT.md` |
| graphql | **7/7** (crit 4: 5,496/0 measurement + falsification triad PASS) | `validation/second-lanes/graphql/DONE-AUDIT.md` |
| lua | **7/7** (crit 4: 963/41 measurement + falsification triad PASS; crit 3 by own census) | `validation/second-lanes/lua/DONE-AUDIT.md` (page headline added 2026-12-15) |
| php | **7/7** (crit 4: 9,204/7,089 measurement + falsification triad PASS; crit 5 regex regression fixed) | `validation/second-lanes/php/DONE-AUDIT.md` |
| clojure | **7/7** (crit 4: 3,843/2,797 measurement + falsification triad PASS) | `validation/second-lanes/clojure/DONE-AUDIT.md` |
| scala | **7/7** (crit 4 MET: measurement 16,367 / 1,586 / 9.690% post-p5 + D12 falsification triad PASS per D25; 182 wrong binds remain open defect 4) | `validation/second-lanes/scala/DONE-AUDIT.md` |
| solidity | **6 of 7 met · 1 not met**: crit 3 MET (live census 53 = 51 test-code + 2 address-built-in); crit 4 MET (1,419 / 0 / 0.000% + D12 triad PASS: 1,321 + 1,419 + 1,419); crit 5 MET after replacing 6 helper regex literals; crit 2 NOT MET (1,141 of 1,285 external unreasoned; 68 name project-declared targets) | `validation/second-lanes/solidity/DONE-AUDIT.md` |
| erlang | **7/7**: page live (36,560 = 17,677 + 2,243 + 7,450 + 0 + 9,190; 48.4% RAW / 51.5% net); crit 4 MET (D27: measurement **8,716/73/0.838%** after the withdrawn-denominator and strict same-line fixes; D12 triad PASS — plant-target 1,055/1,055, plant-text 8,585/8,585, control-open 8,600/8,600; ARM 1 ABSENT per D14); crit 3 MET after the remote-call split (7,579 + 14 + 8, GAP 9,190, unexplained 0) | `validation/second-lanes/erlang/DONE-AUDIT.md` |
| julia | **6/7**: crit 4 **MET** via D12 triad (D26: plant-target 17,541/17,541 caught, plant-text 17,541/17,541 stopped, control-open 17,648/17,648 identical; measurement 17,648 / 103 / 0.584%; ARM4 566 disclosed); crit 3 **NOT MET** (7,855 unexplained) | `validation/second-lanes/julia/DONE-AUDIT.md` |
| objective-c | 6/7: page live (8,103 = 2,660 + 186 + 2,644 + 0 + 2,613; 32.8% RAW / 33.6% net; GAP causes sum 2,613); crit 4 **NOT MET** (D21: only 214 of 867 decided come from this store; one edge class; no per-row verdict; reads no store) | `validation/second-lanes/objective-c/DONE-AUDIT.md` |

## Start here if you want to help

**Six defects all live in one shared file, `src/ast/parallel-indexer.ts`, and all six have proven patches:**

- `docs/second-lanes/PROPOSAL-indexer-plumbing.md` — the narrative, one section per defect.
- `docs/second-lanes/APPLY-ALL-indexer-plumbing.patch` — 24 hunks, built against `c4d697d`; it no longer applies cleanly because defect 2's `resolveDottedTargets` full-index call has since landed in `src/ast/parallel-indexer.ts` (see APPLY-ALL-README §1). Re-derive before applying.
- `docs/second-lanes/APPLY-ALL-README.md` — per-defect rows recovered, the apply order, and the acceptance test.

| defect | rows recoverable |
|---|---:|
| 8 passes ignore `metadata.importProjectFile` | lua: 65 mis-binds → 0 |
| `resolveDottedTargets` never called on a full index | clojure: +4,721 |
| `applyStrictAbsentContradictionRestore` compares `s.name` | clojure: 170 calls |
| `applyR1ScopingRefusal` discards what `r1` bound (php) | php: +7,629 |
| the same refusal pass, erlang separator (4b) | erlang: +5,475 |
| the external-claim gate unbinds the ROW, not the CLAIM | scala: 888 contradictions — **CLOSED on the store of record by the lane-owned post-index pass** `p5-refute-bound-externals.ts` (ARM 4 888 -> 0; a re-check reads 0 scala bound-and-external; bound rows 870,533 unchanged) |

**Acceptance after applying:** re-index, then run
`validation/second-lanes/instrument/stage-invariant.ts <brain.db>` — it names every withdrawal class and warns
when any single class holds more than 5% of bound rows. Bound rows must be non-decreasing per lane.

## Instruments worth reusing

| instrument | what it answers |
|---|---|
| `validation/second-lanes/instrument/denominator.ts` | contract closure + both coverage ratios, per language |
| `validation/second-lanes/instrument/c2-reason-check.mts` | criterion-2 reason coverage across all ten lanes: external rows with `externalReason`, by-design rows with `bindingPolicy`, residual-policy and GAP counts (imports the canonical `isByDesignPolicy`) |
| `validation/second-lanes/instrument/stage-invariant.ts` | did a pass discard another pass's evidence? |
| `validation/second-lanes/instrument/census-apply-all.ts` | before/after diff for the patch bundle |
| `validation/second-lanes/REGRESSION-AUDIT.md` | do the certified lanes still hold on today's code? |

## The rule this campaign keeps re-learning

**A document is a claim with a timestamp.** Three times in this workstream an audit was accurate when written and
false by the time it was quoted — lua said 5/7 for criteria already closed, erlang's ledger entry said 6/7 within
the round it was written, and the README table inherited both. **Re-derive from the store before quoting a
number**, and when a lane's number and the store's number disagree, the store wins.
