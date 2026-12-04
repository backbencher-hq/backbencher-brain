# PYTHON — R1 PARTIAL (2026-12-04)

**STATUS: NO COMPLETE MEASUREMENT EXISTS. THIS FILE IS A PARTIAL, NOT A RESULT.**
The lane was stopped mid-run by the lead (top-15 wave dispatched out of order: 10 lanes on a cap-8
box, ~2 GB free — the exact memory pressure that produces the degraded runs this round fights).
Neither declared-arm run finished, so **no residual is quoted here and none may be.**

## 0. What was actually run

Command (the DECLARED arm — declaration `meta.arm` = `"no --index, the fail-closed control"`,
`meta.population` = `... index=no`; `--index` was NOT passed, correctly):

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
  bun run script/m14/incoming-gate.ts python 'py,pyi,pyw' 0
```

| run | log | outcome | last progress line |
|---|---|---|---|
| 1 | `validation/m14/measurements/py-r1/declared-arm-run1.log` | **PARTIAL — timeout (exit 124)** | `… 8000/11489 parsed (0 failed, 0 degraded) 1628s` |
| 2 | `validation/m14/measurements/py-r1/declared-arm-run2.log` | **EMPTY — killed before first progress line** | (0 bytes) |

**PARTIAL run 1: 8,000 of 11,489 parsed, `failed 0`, `degraded 0`, no final table.** It parsed
cleanly and never printed a verdict. Its numbers are a truncated prefix and are NOT a measurement of
this lane — they are not comparable to the declaration's closure and are not written down as one.
Both-runs-identical was the bar; two runs did not complete, so that bar is unmet, not failed.

Elapsed cost, measured: ~3.3 s/file wall-clock under the 8-lane memory pressure (1,628 s to 8,000
files). A whole-population run at this rate is ~40 min, which exceeds the 2,400 s ceiling each run was
given. **This is a real constraint on the lane and is recorded rather than worked around.**

## 1. Two population facts that MUST be settled before re-arming

1. **`BB_CORPUS_ROOT` is load-bearing and the two spellings are different populations.** The
   declaration's `meta.corpusRoot` says `$PWD/.corpus`; this checkout's `.corpus` holds **158**
   `.py/.pyi/.pyw` across **2** repos, while `<corpus-root>/bb_tests/repositories` holds
   **11,489 across 49**. The declaration's own `meta.corpusRoot` therefore does NOT name the
   population its numbers came from — the numbers match `bb_tests/repositories`, not `.corpus`.
   Measured both during this round. **The re-arm must name `bb_tests/repositories` explicitly and
   the declaration's `corpusRoot` field is WRONG as committed.**

2. **The declaration's population string is stale, and staleness here is not cosmetic.**
   `meta.population` reads `parsed=11559/11559 admitted=11559 ... index=no`; the corpus measure this
   round is **11,489 admitted / 49 repos**. `populationFingerprint()` (`incoming-gate.ts:3434`)
   builds the string from `parsed/files + admitted + exts + index`, and `declaredRuled`
   (`:3951`) only counts rulings whose `population` **equals that fingerprint exactly**. A ruling
   measured over 11,559 contributes **0** to a run over 11,489. The lane's 6 rulings therefore
   currently contribute nothing to clause 3 on the live corpus, whatever their counts say.

## 2. Two named defects found by reading the contract (NOT yet fixed, NOT measured)

These are structural and the re-arm should start from them. Both are in the gate's own terms.

**DEFECT A — `corpusRoot` names a population its numbers did not come from.** See §1.1.
This is the clause-4/5 defect "the doc's cited path must resolve": the declaration cites a corpus
root that is a different, 73×-smaller population.

**DEFECT B — `grammarVocabulary` is never assigned on a real measurement, so clause 6's machine
refuter NEVER RUNS.** `clause6Check` reads `(rep as any).grammarVocabulary`
(`incoming-gate.ts:3963`), but a whole-repo grep finds **no assignment** of that field anywhere:
the only two hits are the reader at `:3963` and a *separate* shape in
`script/m12/yaml-node-types-compare.ts:88`. The `GrammarVocabulary` helper (`:3573`) and
`KIND_CANDIDATES` (14 entries, verified present for all 14 kinds) exist and are correct — nothing
feeds them. Consequence, stated in the gate's own words at `:3562`: an `undefined` vocabulary is
reported as **"the refuter did not run"**, and a refuter that does not run cannot refute — nor can
it certify. **Clause 6 currently passes or fails on `reason`/`falsifier` presence alone, with its
one falsifiable arm inert.** This is precisely the "a check that cannot fail is not evidence"
category, and it is the strongest thing this round produced.

Both defects are claims about source, verified by grep and by reading the call site — **neither is
a measurement and neither is claimed as one.**

## 3. What was NOT done (the re-arm's opening work)

- Clause 3/6 were **not** re-derived over a complete run. The 6 existing rulings were not priced
  against a residual, because no residual from this round exists.
- The 14 syntactic kinds were **not** answered for in a fresh declaration.
- `docs/analyzers/python.md` was **not** edited: its numbers belong to the 2026-11-27 run, and
  editing them against a partial would be exactly the carried-forward number this programme forbids.

## 4. Re-arm checklist

1. Fix `meta.corpusRoot` to `<corpus-root>/bb_tests/repositories`; confirm it is the population.
2. Re-measure the whole population **on an idle box** (not under the top-15 wave). Budget ≥45 min,
   or use `--repo=` batching to shard it; either way run it **twice** and require `degraded 0`,
   `failed 0`, identical residual.
3. Re-issue the `meta.population` string from the fresh run **before** re-issuing rulings, so the
   fingerprint matches and clause 3 can actually count them.
4. Fix DEFECT B (assign `rep.grammarVocabulary` from the python grammar's `nodeTypeCount`/
   `nodeTypeForId`) — otherwise clause 6's refuter is decorative for this lane.
5. Only then answer for the 14 kinds. Python HAS classes, multiple inheritance, mixins and
   decorators, so a zero on `extends`/`mixes_in`/`decorates` is almost certainly a real defect;
   `implements` is the one kind where a genuine `notExpressible` may survive — it still needs a
   reason and a run falsifier, and substring matching can refute but never prove. State that floor.
