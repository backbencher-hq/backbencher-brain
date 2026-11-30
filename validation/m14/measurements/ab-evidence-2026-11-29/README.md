# The A/B evidence behind three of this round's published numbers

These are the raw gate logs from the Lead's own BEFORE/AFTER runs. They were sitting in `.lead-probe/`, a
scratch directory that no checkout would contain, while the numbers they prove were published in the round
ledger and in three review pages. **A published number whose log is untracked is a number nobody can check.**

Each pair is a same-analyzer A/B: the feature disabled (BEFORE), the gate re-run, the analyzer restored and
verified byte-identical, the gate re-run again (AFTER). The logs differ **only** in the columns the feature
touches — that is what makes them evidence rather than two runs.

## `kotlin-typeparams-{BEFORE-FIX,AFTER}.log` — type-parameter symbols

```
BEFORE  uses        edges 8,322  resolved 5,494      references  edges 24,749  resolved 7,678
AFTER   uses        edges 8,322  resolved 5,596      references  edges 24,749  resolved 9,507
                  ^^^^^ INVARIANT                              ^^^^^^ INVARIANT
```
**Both edge counts are unchanged and both resolved counts rose** — the additive signature that says nothing
was displaced. `references` +1,829 and `uses` +102. This is the pair behind ledger §22.3.

## `scala-overrides-BEFORE-FIX.log` — the `overrides` target spelling (SDJ-14)

The lane's largest zero column: `overrides` read **0 resolved of 15,601**, and the fix took it to
**1,415/1,415** on the 729-file arm. Retained because a 0→100% move on one type is exactly the kind of
claim that needs its before-shot.

## `swift-typeparams-{BEFORE-FIX,AFTER}.log` — swift's type-parameter symbols

Same additive signature on swift's arm. The `uses` +65 / `calls` +4 rows all resolved, edges invariant.

## `swift-decorates-renders-gate.log` — the `decorates` emitter, and `renders` as a corpus shortage

This is the run that settled the round's most-misdiagnosed question. It shows `decorates` **1,913 edges**
(0 before the emitter existed) and `renders 1` — one real edge for a whole 98-file repository, which is the
evidence that swift's `renders` is a **corpus shortage** and not a missing emitter.

## `scala-decorates-gate.log` — scala's `decorates` emitter

`decorates 416` edges on cats-effect, with 73 ambiguous and **343 unresolved left unclaimed** — the log that
shows the emitter works AND that the external-annotation half was deliberately not claimed.

## How to read them

The gate's table is one row per relationship type:
`type · edges · resolved · collRes · amb(decl) · amb(kind) · unresolved · extOK · ext? · extFAIL · bindOK ·
bind? · bindFAIL · causeOK · causeFAIL`.

When checking one of these numbers, read the **edges** and **resolved** columns together: a rise in `resolved`
with a rise in `edges` is ambiguous, a rise in `resolved` with **`edges` invariant** is the additive case.
