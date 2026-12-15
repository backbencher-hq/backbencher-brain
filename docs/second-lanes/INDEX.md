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

**Five lanes are 7/7 on the PLAN's own standard: protobuf, lua, graphql, clojure and php** (its oracle now has the D12 falsification triad,
lead re-run: plant-target 699/699 caught, plant-text 946/946 stopped, control-open 946/946). Every other
lane is re-opened on criterion 4's arm clause (LEDGER D11/D12) and several on other criteria as well, each
on lead-measured evidence, not an audit's own claim.

| analyzer | criteria (2026-12-15) | audit |
|---|---|---|
| protobuf | **7/7** (crit 4: 946 decided / 0 wrong + falsification triad PASS; crit 5 fixed a helper regex the census cannot see) | `validation/second-lanes/protobuf/DONE-AUDIT.md` |
| graphql | **7/7** (crit 4: 5,496/0 measurement + falsification triad PASS) | `validation/second-lanes/graphql/DONE-AUDIT.md` |
| lua | **7/7** (crit 4: 963/41 measurement + falsification triad PASS; crit 3 by own census) | `validation/second-lanes/lua/DONE-AUDIT.md` (page headline added 2026-12-15) |
| php | **7/7** (crit 4: 9,204/7,089 measurement + falsification triad PASS; crit 5 regex regression fixed) | `validation/second-lanes/php/DONE-AUDIT.md` |
| clojure | **7/7** (crit 4: 3,843/2,797 measurement + falsification triad PASS) | `validation/second-lanes/clojure/DONE-AUDIT.md` |
| scala | 6/7, crit 4 NOT MET (182 wrong binds, 1,379 not bound, 24 missed; 9.690% post-p5) + arm clause PARTIAL | `validation/second-lanes/scala/DONE-AUDIT.md` |
| solidity | re-opened: crit 2 (1,141 unreasoned external), crit 3 (53 GAP), crit 5 — being re-derived | `validation/second-lanes/solidity/DONE-AUDIT.md` |
| erlang | re-opened: crit 7 (page stale) + crit 4 arm clause; ARM 1 ABSENT disclosed (D14) | `validation/second-lanes/erlang/DONE-AUDIT.md` |
| julia | re-opened: crit 3 (7,855 unexplained; page says "never indexed" while store exists) + crit 4 arm clause | `validation/second-lanes/julia/DONE-AUDIT.md` |
| objective-c | re-opened: crit 3 (cause counts), crit 4 (header-only oracle, no triad), crit 7 (page/audit stale) | `validation/second-lanes/objective-c/DONE-AUDIT.md` |

## Start here if you want to help

**Six defects all live in one shared file, `src/ast/parallel-indexer.ts`, and all six have proven patches:**

- `docs/second-lanes/PROPOSAL-indexer-plumbing.md` — the narrative, one section per defect.
- `docs/second-lanes/APPLY-ALL-indexer-plumbing.patch` — 24 hunks, applies cleanly (`git apply --check` → 0).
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
