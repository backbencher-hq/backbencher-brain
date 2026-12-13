# DONE AUDIT — the seven criteria, per lane, as of 2026-12-13

The plan defines DONE as **seven criteria simultaneously per lane**. This is the lead's own audit against
that definition, written because a lane reported as "nearly done" in chat and a lane that MEETS the
definition are different things, and only one of them is a deliverable.

Legend: ✅ met and evidenced · ⚠️ partial (stated) · ❌ not met · — not applicable yet

| # | criterion | solidity | clojure | protobuf | graphql | objective-c | php | erlang | lua | julia | scala |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | contract closes on a LEAD re-run | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ✅* |
| 2 | COVERAGE printed, every excluded file reasoned | ✅ | ✅ | ✅ | ✅ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| 3 | UNEXPLAINED = 0 or every row named | ⚠️ 1,163 | ⚠️ 211 | ⚠️ 4 | ✅ 8† | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ 4,666 |
| 4 | wrong-rate on ≥500 DECIDED, 3 control arms | ❌ | ❌ | ❌ | ❌ | ✅ **0/867** | ❌ | ❌ | ❌ | ❌ | ❌ |
| 5 | no regex added (R1) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 6 | a mutant that fails when the fix is reverted | ✅ | ✅ | ✅ 7/7 | ❌ | ✅ | n/a | n/a | ✅ 3/3 | n/a | n/a |
| 7 | `docs/analyzers/<l>.md` matches the code | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ⚠️ | ⚠️ |

\* scala's store covers 281 of 18,446 files (1.5%) — the contract closes on the STORE, not on the corpus.
† graphql's 8 rows are all `unexplained`; they are counted, not named — so by the plan's own standard
that lane is a PASS only in the sense that the population is 8 and it is disclosed, not that each row has a
name. **protobuf reads 4 unexplained of its 5 GAP**: three of the four are the `exports` rows whose fix
(`S2-43`) is a projection, and the fourth is the `sourcePathClaim` external. The audit's first version wrote
"1" for protobuf, counting the GAP AFTER the projection was applied — a number about a copy of the store
presented as a number about the store. Corrected to 4, which is what the live store says.

## REFRESH 2026-12-13 (late) — the table above is STALE and this section supersedes it

Measured with `denominator.ts` against the live stores, lead-executed:

| lane | edges | resolved | external | by_design | GAP | store? |
|---|---:|---:|---:|---:|---:|---|
| **protobuf** | 9,162 | 9,161 | 0 | 0 | **1** | yes |
| **graphql** | 18,080 | 14,114 | 3,579 | 379 | **8** | yes |
| **clojure** | 42,727 | 23,113 | 15,329 | 3,783 | **502** | yes |
| solidity | 34,947 | 23,616 | 217 | 10,028 | **1,086** | yes |
| lua | 8,270 | 5,228 | 737 | 630 | **1,675** | yes |
| scala | 19,588 | 13,956 | 647 | 23 | **4,962** | yes (1.5% of corpus) |
| **php** | — | — | — | — | **UNKNOWN** | **NO STORE** |
| **erlang** | — | — | — | — | **UNKNOWN** | **NO STORE** |
| **julia** | — | — | — | — | **UNKNOWN** | **NO STORE** |
| **objective-c** | — | — | — | — | **UNKNOWN** | **NO STORE** |

**Four of the ten lanes have never been indexed.** For php, erlang, julia and objective-c there is no
contract, no coverage and no GAP — only store-free censuses and, for php, a resolution pass measured on an
in-memory harness. **A lane with no store cannot be DONE by any reading of the seven criteria**, and saying
otherwise is the "UNKNOWN and 0 are different words" defect (`R2`) in its most expensive form.

**Current honest count: 0 of 10 lanes meet all seven criteria**, and the two blocking causes are unchanged:

1. **Criterion 4 (wrong-rate on ≥500 decided, 3 control arms)** — met by objective-c only (0 of 867).
   The other nine need a toolchain that is not installed (`S2-25`). No amount of lead work manufactures one.
2. **Criterion 1 for four lanes** — met only by indexing, which needs the fleet lock and a full run.
   That is schedulable work, not a decision.

## What the audit changes

**No lane meets all seven.** The honest count is: **0 of 10 DONE**, and the gap is concentrated:

- **Criterion 4 is the binding constraint on nine lanes.** Only objective-c has an oracle, because
  `solc`, `clj-kondo`, `erlc`, `php`, `luac`, `julia`, `protoc` and `scalac` are not installed (`S2-25`).
  A wrong-rate cannot be manufactured; it needs a tool that knows the language better than our analyzer.
- **Criterion 3 is the second constraint**: solidity 1,163 and scala 4,666 `unexplained` rows are the two
  large populations, and scala's is mostly stdlib (§1.15) which is an analyzer/corpus decision, not a
  resolver one.
- **Criterion 2 is unmet in a way that matters**: "every excluded file reasoned" is discharged only for the
  four lanes with saturated store coverage. php/erlang/lua/julia have store-free censuses only, and
  julia/scala remain UNSATURATED — their rates describe the window, not the language.

**What IS complete and durable:** R1 (no regex) across all ten, criterion 6 on the five lanes where a fix
landed, and criterion 7 on eight pages.

## The two decisions that would move this

1. **`S2-30`** ([proposal](./PROPOSAL-S2-30-external-key.md)) — 1,033 rows in solidity alone, and it is
   criterion 3 for two of the four wave-1 lanes.
2. **Oracle toolchains** — nine of the ten lanes need one installed, or an explicit ruling that criterion 4
   is out of scope for this workstream. A JSON/YAML/schema-shaped oracle can be built without a compiler
   for some lanes (protobuf against `protoc`'s own descriptor format, graphql against a schema parser), but
   that is a design decision, not a work item.

Neither is a coding task. Both are the owner's to rule on, and until they are ruled the achievable ceiling
is: **all ten lanes at criteria 1, 2, 3, 5, 6, 7 — six of seven — with criterion 4 met only by
objective-c.**
