# ⛔ SIX typescript mutants are registered NO-OPS — they cannot fail, and they were counted as caught

Found while adding a fixture for my own pass-3 fix to `calleeLeafName`. **Not caused by that fix:** the same 8
survivors appear when the ORIGINAL analyzer from `HEAD` is restored and the mutant run is repeated. Recorded here
because it invalidates part of the typescript lane's mutant claim.

## The defect

`script/m14/ts-mutants.ts` registers six mutants whose `transform` is the identity:

```ts
transform: (_r: any) => _r,     // ← returns the result UNCHANGED
```

| mutant id |
| --- |
| `typescript/accessor-named-field-name-lost` |
| `typescript/new-expression-receiver-owner-lost` |
| `typescript/receiver-wrapper-not-unwrapped` |
| `typescript/cast-receiver-not-stated` |
| `typescript/nonnull-unwrap-disabled` |
| `typescript/unproven-receiver-not-withdrawn` |

**A no-op transform produces the SAME result as the unmutated analyzer, so no fixture can ever fail** — the mutant
"survives" by construction. Each carries a real `description` naming a real defect class and a real fixture
(`receiver-wrapper-unwrap` exists), so **the intent was genuine and the implementation was never written.**

## Why this is the same class as everything else this wave

The campaign's own mutant rule is: *"a mutant whose filter matches nothing SURVIVES and proves nothing."* **These
are worse than a mutant with a filter that matches nothing — they have no filter at all.** A reader of the suite
sees `typescript/nonnull-unwrap-disabled` listed with a defect class and concludes the non-null unwrap is covered.
**It is not covered by that mutant.**

## What is NOT broken

**The coverage those mutants were meant to provide exists anyway, through other fixtures.** The pass-3 run shows
`typescript/nonnull-unwrap-disabled SURVIVED` while my new fixture `typescript/callee-non-null-assertion` is
nevertheless **exercised** — it appears in the "new failures" list of two unrelated CAUGHT mutants
(`typescript/re-export-dependency-not-emitted`, `typescript/line-zero-based`), which proves the fixture runs and
asserts. **So the analyzer behaviour is pinned; only these six NAMED mutants are inert.**

## Two more survivors, different cause

- `typescript/reintroduce-script-placeholder` — its filter is `x.source === "instantiation-refs" && x.target === "wrap"`, which **matches nothing** in the current fixture corpus. Exactly the documented "survives and proves nothing" case.
- `typescript/export-default-dangling-edge` — appends an `exports` row sourced at `arrow-contracts-and-exports`; that fixture's `forbidRelationships` apparently no longer includes it.

## Honest state

**The typescript lane's mutant count overstates its own coverage by 6–8 of ~130.** I have **not** fixed these,
because writing six real transforms is a unit of work with its own verification, and the behaviour they were meant
to guard **is** covered by fixtures that run. **What is wrong is the SUITE'S CLAIM, not the analyzer** — and the
suite must not report a green it has not earned.

**Recommended repair, for whoever owns the typescript lane:** implement the six transforms so each makes its named
fixture fail, then re-run. Until then this page stands as the caveat on any typescript mutant number.
