# Second lanes — where everything lives

A short index for the ten assigned analyzers. **The per-lane `DONE-AUDIT.md` is the authority**; anything in this
file can go stale and the audits are re-derived from a store.

## The seven criteria

1. **Contract closes on a lead re-run** — `denominator.ts` exits 0, buckets sum, both arms agree.
2. **Coverage printed, every excluded file reasoned** — RAW **and** net-of-external ratios on one line.
3. **UNEXPLAINED = 0, or every remaining row named** — each gap row has a name and a mechanism.
4. **Wrong-rate on ≥500 decided rows, three control arms** — a source-reading oracle that shares no code.
5. **No regex added** — the fix adds no regex construct.
6. **A mutant fails when the fix is reverted** — falsifier observed RED on revert, GREEN on restore.
7. **Docs match the code** — `docs/analyzers/<lang>.md` carries the measured state, not an earlier claim.

## Status

| analyzer | criteria | audit |
|---|---|---|
| protobuf | **7/7** | `validation/second-lanes/protobuf/DONE-AUDIT.md` |
| graphql | **7/7** | `validation/second-lanes/graphql/DONE-AUDIT.md` |
| solidity | **7/7** | `validation/second-lanes/solidity/DONE-AUDIT.md` |
| lua | **7/7** | `validation/second-lanes/lua/DONE-AUDIT.md` (3 and 7 corrected 2026-12-15) |
| php | **7/7** | `validation/second-lanes/php/DONE-AUDIT.md` |
| clojure | **7/7** | `validation/second-lanes/clojure/DONE-AUDIT.md` |
| erlang | **7/7** | `validation/second-lanes/erlang/DONE-AUDIT.md` — criterion 4 is a **store-binding** rate |
| scala | 5/7 | `validation/second-lanes/scala/DONE-AUDIT.md` — criterion 4 not met in kind: 185 wrong binds, 888 self-contradictions |
| julia | 3/7 + 2 partial | no DONE-AUDIT; see `LEDGER.md` §1.73 and `validation/second-lanes/julia/` |
| objective-c | not certified | no store; `validation/second-lanes/objective-c/STORE-RUNBOOK.md` |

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
| the external-claim gate unbinds the ROW, not the CLAIM | scala: 888 contradictions |

**Acceptance after applying:** re-index, then run
`validation/second-lanes/instrument/stage-invariant.ts <brain.db>` — it names every withdrawal class and warns
when any single class holds more than 5% of bound rows. Bound rows must be non-decreasing per lane.

## Instruments worth reusing

| instrument | what it answers |
|---|---|
| `validation/second-lanes/instrument/denominator.ts` | contract closure + both coverage ratios, per language |
| `validation/second-lanes/instrument/stage-invariant.ts` | did a pass discard another pass's evidence? |
| `validation/second-lanes/instrument/census-apply-all.ts` | before/after diff for the patch bundle |
| `validation/second-lanes/REGRESSION-AUDIT.md` | do the certified lanes still hold on today's code? |

## The rule this campaign keeps re-learning

**A document is a claim with a timestamp.** Three times in this workstream an audit was accurate when written and
false by the time it was quoted — lua said 5/7 for criteria already closed, erlang's ledger entry said 6/7 within
the round it was written, and the README table inherited both. **Re-derive from the store before quoting a
number**, and when a lane's number and the store's number disagree, the store wins.
