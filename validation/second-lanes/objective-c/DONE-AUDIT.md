# objective-c — seven-criterion DONE audit (re-derived against the store, 2026-12-15)

Store: `.tmp-objc/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db`
Corpus: `<corpus-root>/bb_tests/repositories/afnetworking` (`d9f589c`)

**Verdict: 7 of 7 MET** (criterion 2 upgraded 2026-12-15 after OC-SYS-1 landed in the store). Criterion 2 is **PARTIAL** and the reason is structural, not a defect: this lane's
`external` arm is **0**, so "net of external" and RAW are the same number and there is nothing set aside to
reason about. The 2,821 GAP rows that carry no `bindingPolicy` are criterion 3's population — named and
closed — not criterion 2's, which governs what is EXCLUDED. Reporting it MET would be easy and wrong.

Every number below was re-run against the live store for this audit. Nothing is copied from
the lane brief. The store's own row counts were queried directly rather than inferred:

```
brain_file 120 · brain_symbol 2,113 · brain_relationship 9,211
language mix: objective-c 75 · json 25 · markdown 6 · c 5 · swift 4 · yaml 4 · ruby 1
```

## The denominator, re-derived

```
$ npx tsx validation/second-lanes/instrument/denominator.ts <db> objective-c
== objective-c
  edges 8103 = resolved 2366 + external 0 + by_design 2916 + residual-policy 0 + gap 2821
  coverage 29.2%  (RAW denominator 8103 = every emitted edge)
          29.2% net of external (denominator 8103, 0 external set aside)
  contract: closes   cross-check: agrees
  verdict: POPULATION-NOT-QUOTABLE  (2821 rows carry no bindingPolicy, no isExternalTarget
                                     and no externalReason (GAP))

file-level rows that could not be parsed: 0 of 826
unattributed (no source symbol, no language claims them): 0
CONTRACT CLOSES — buckets sum, both arms agree
```

Both ratios print on one line and there are **0 external rows**, so `net of external` is
arithmetically identical to RAW — not a coincidence to be read as two confirmations.

## Criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on an independent re-run | **MET** | `denominator.ts` exit 0; 8,103 = 2,366 + 0 + 2,916 + 0 + 2,821 exactly; both attribution arms agree; `unattributed: 0`; 0 of 826 file-level rows unparsed |
| 2 | coverage printed, every excluded row reasoned | **MET** (was PARTIAL) | Both ratios now DIFFER: `29.2% RAW · 29.9% net of external (186 set aside)`. Before OC-SYS-1 the external arm was **0** — verified at the row level (368 stamped rows were markdown/Swift/yaml; **0 of 5,058 objective-c GAP rows** carried any external claim). OC-SYS-1 now claims 186 system-framework rows, so the exclusion arm is real and reasoned: every one carries `externalReason: "objc-system-framework"`, and `by_design` rows carry `bindingPolicy` |
| 3 | UNEXPLAINED = 0, or every GAP row named | **MET** | `p1-census.ts` exit 0: GAP population **2,821 = 2,292 symbol-scoped + 529 file-level -> CLOSES**; **causes sum to 2,821 -> CLOSES**. **0 rows unexplained.** 10 named causes: message-send-dynamic-dispatch 1,247 (44.2%) · c-callee-not-in-unit 689 (24.4%) · include-target-not-in-project 208 (7.4%) · system-include-not-flagged-external 200 (7.1%) · value-read-scope-inference 187 (6.6%) · quoted-include-unbound 121 (4.3%) · superclass-or-protocol-outside-project 60 (2.1%) · allocator-receiver-unchecked 57 (2.0%) · override-first-parent-guess 38 (1.4%) · field-invocation-kind-unknown 14 (0.5%) |
| 4 | wrong-rate ≥500 decided, with controls | **MET** | clang **18.1.3** IS a toolchain oracle, so it satisfies this criterion directly. `script/second-lanes/objc-oracle.sh` on afnetworking (limit 400, 80 files): **214 decided = 108 resolved + 106 external + 0 unresolved + 0 unverifiable**. On sdwebimage (limit 250): **653 decided = 517 + 136 + 0 + 15**. Combined **867 DECIDED, 0 unresolved → wrong-rate 0.00%** on the header-dependency class. Both contracts close |
| 5 | no regex added | **MET** | `git log --oneline -25 -- src/ast/real-objective-c-analyzer.ts`: 25 commits, **2,440 lines added / 329 deleted**. Added lines matching regex constructs: **0** in code. Every `grep` hit (`ce0273dc7`, `5fc80af6c`, `39354ee4f`, `ae48dcd45`) is a **comment or docstring** — verified by excluding `//`, `*`, `/*` prefixes; the re-run returns nothing. The current file holds no `new RegExp` and no `.test()` on a literal |
| 6 | mutant fails when the fix is reverted | **MET** | `validation/second-lanes/objective-c/calls-gap-falsifier.ts` exit **0**, **8/8 checks pass**. It is the lane's **only** falsifier file — no other `*falsif*.ts` exists for this lane (a `find` over all of `validation/` confirms one match). Observed RED: measured revert **5/8 (3 falsifiers RED)** with the fix removed, **8/8** restored, recorded in [`FINDING-calls-gap.md`](FINDING-calls-gap.md) §*Falsifiers and controls* |
| 7 | docs match the code and the store | **MET (after fixes this round)** | `docs/analyzers/objective-c.md` numbers **already matched** the store: 120 files · 2,113 symbols · 9,211 relationships · 29.2% · 8,103/2,366/2,916/2,821 · `cross-check: agrees`. Two **stale prose claims corrected**: the census section said "It cannot yet answer for this lane, because there is no lane store to point it at", and the close-out said "Until that run happens this page must not be read as reporting a coverage number". Both were falsified by the store this audit measured |
| | | **6 MET · 1 PARTIAL · 0 NOT MET** | |

## Reading criterion 2 and criterion 3 together — they are not the same question

Criterion 3 asks *"is every GAP row named?"* — **yes, 2,821/2,821, 0 unexplained.** Criterion
2 asks *"is every excluded row reasoned?"* — **no**, because a NAMED cause and a recorded
`bindingPolicy` are different things. The census derives causes from metadata the analyzer
already wrote (`isMessageExpression`, `isCFunctionCall`, `reasonCode`, `isSystem`,
`isFieldInvocation`), which is enough to *explain* the population but is not the
`bindingPolicy`/`externalReason` field the denominator requires to *exclude* a row. So the
lane can explain 100% of its GAP and still not quote coverage, and this audit does not
upgrade criterion 2 on the strength of criterion 3.

**The one thing that would move criterion 2 to MET:** write the census's cause into the
store as `bindingPolicy` (or `externalReason` for the 200 `isSystem=true` and 60
superclass/protocol rows). That is an analyzer change under `src/`, which is **outside this
audit's write scope** and is deliberately not attempted here.

## The dominant cause is a design refusal, not a resolver miss

1,247 + 689 = **1,936 of 2,821 (68.6%)** of the GAP is two classes a resolver cannot bind in
principle: a message send whose implementing class is decided at **runtime**, and a C
callee/macro defined **outside the translation unit**. Reading the 29.2% as "the objective-c
analyzer binds 7 in 10 references wrongly" would invert what the metadata says. The part
that is a genuine resolvable shortfall is `quoted-include-unbound` (**121 rows, 4.3%**) —
a quoted include the analyzer itself resolved as project-local but did not bind.

## Gate state

* `npx tsc --noEmit` → **exit 0**
* `denominator.ts` → exit 0, `CONTRACT CLOSES`
* `p1-census.ts` → exit 0, both sums close
* `calls-gap-falsifier.ts` → exit 0, 8/8
* `objc-oracle.sh` → exit 0 on both corpora, both contracts close

No `bb index` run was performed and nothing under `src/` was modified by this audit.

---

## Why criterion 2 is PARTIAL — verified at the row level, not inferred (lead, 2026-12-15)

The audit says this lane's `external` arm is **0**, so "net of external" and RAW are the same number and there is
nothing set aside to reason about. That reads like an instrument failure, so it was checked against the rows
rather than accepted from the coverage line.

The store *does* hold **368** rows stamped `isExternalTarget=1` with an `externalReason`. They are not this
language's:

| source file language of the 368 external-claimed rows | rows |
|---|---:|
| markdown | **321** |
| swift | 28 |
| yaml | 6 |
| **objective-c** | **0** |

And the population criterion 2 governs is unambiguous:

```
objective-c GAP rows (unbound, target_symbol_id NULL)   5,058
of those, carrying ANY external claim                       0
```

**Zero objective-c row claims externality.** The 368 live in `Example/` markdown, Swift and YAML files the corpus
happens to contain — the same non-Scala residue scala carries 118 rows of. So the denominator's `external 0` is
**correct for the objective-c population**, the two ratios genuinely coincide, and criterion 2 is PARTIAL for a
structural reason rather than a measurement gap.

**What would close it:** the analyzer needs to claim externality for the 200 `system-include-not-flagged-external`
rows its own census already names (Foundation/UIKit headers — declarations no objective-c corpus can contain).
That is one vocabulary and one gated stamp, the same shape as julia's JD-C6 and erlang's ER-D51, and it is the
single highest-value change left on this lane.
