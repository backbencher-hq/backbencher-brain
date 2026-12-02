# The leading-dot `imports` claim was measured against the wrong side — verified, and NOT a defect

The julia lane's rate census reported **30 of 129 `imports` rows (23.3%) as `badTarget`**, with the diagnosis:

> *"Every `imports` row is one spelling: `using .Core: …` → oracle publishes `".Core"`, analyzer publishes
> `"Core"`. `moduleOfEntry` → `pathText` never strips the leading dot. One `stripPrefix('.')` fixes 23.3% → ~0."*

**The premise is wrong, and running both sides on the same file shows it.** The Lead verified:

```
file: Compiler/src/bindinginvalidations.jl   (source: `using .Core: SimpleVector, CodeInfo`)
  ORACLE   imports rows containing Core: [ '.Core' ]
  ANALYZER imports rows:                 [ '..Compiler', '.Core' ]
```

**The analyzer emits `.Core` too.** Both sides agree on the spelling, so stripping the dot in the oracle alone
would not fix a rate — **it would MANUFACTURE 30 disagreements**, because the analyzer would still say `.Core`.

**Sized properly on a 120-file arm:**
```
files with a leading-dot imports target:  20
rows:                                     33
of those, ALL were found BY READING THE ANALYZER'S OWN OUTPUT   (33/33)
```

**And the census's own artifact says the same thing twice over:** its BAD-TARGET lines are labelled
`references`, not `imports`, so the count was taken against a label the rows were not in.

## Why `.Core` is not a `badTarget` at all

The source is `using .Core: SimpleVector, CodeInfo`. **The leading dot is Julia syntax with meaning** — it means
*relative to the current module*, not an absolute top-level package. So `.Core` is the **faithful** spelling of
that relation; stripping it to `Core` would make a relative dependency indistinguishable from the top-level
`Core` package, which is a different module.

**The rows carry that distinction themselves:** `metadata = {"juliaSpecific":true,"importForm":"using_statement",
"isExternal":false, …}` — the analyzer classified these as **non-external**, which is exactly right for a
relative reference.

## What the census actually found, and what it did not

- **It found a real, well-formed observation:** 33 rows use a dotted module spelling, on 20 files.
- **It did NOT find a defect:** the two sides agree, the spelling is semantically correct, and the "23.3%" is a
  rate of the *name-shapedness test* (is this a valid identifier?), not of any disagreement.
- **The recommended fix would have been a regression.** One `stripPrefix(".")` in the oracle alone moves 30 rows
  from agree to disagree. To change it at all it would have to change **both sides together** — and it should
  not, because the dot is true.

**The transferable point:** the `badTarget` test asks *"is this a plausible identifier?"* and answers it with a
regex. **A language that encodes meaning in punctuation will always fail that test on the rows where the
punctuation is the meaning.** `.Core`, `..Compiler`, `.-` and `Base.:(==)` are all in this category — **the
census's 0.626% "bad target" rate is therefore an upper bound on nonsense, not a defect count**, and every row in
it needs the same two-sided adjudication this one got.

## State

julia `imports`: **3,384 edges · 954 resolved · 1,244 external · 851 unresolved.** The 851 are the corpus's own
external floor and were never the question. **No analyzer change, no oracle change, no fixture owed.**
