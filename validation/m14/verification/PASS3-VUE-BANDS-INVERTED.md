# vue's confidence bands are INVERTED for `references` — because the band is a relation KIND in disguise

The last open question on vue: **do the bands predict anything?** For `calls` the answer was already no (one
constant). For `uses`/`references` the counts showed spread, so the question was whether that spread is signal.

**Measured on `element-plus`, 700 files, against the repo's own published declaration names:**

```
band                rows   resolved   resolve%
references@0.8       248        248    100.0%     ← the LOW band resolves PERFECTLY
references@0.95      297         60     20.2%     ← the HIGH band resolves FIFTH as often
uses@0.95          1,056      1,056    100.0%
uses@0.9              90         90    100.0%
uses@0.85            165         54     32.7%
calls@0.9          2,046        119      5.8%     ← one band, nothing to compare
```

**`references@0.8` is a PERFECT band and `references@0.95` resolves at a fifth of that rate.** A consumer
thresholding on confidence — the exact use the column exists for — **gets the truth backwards on vue's
`references`.**

## The cause: two different relations wearing one label

The metadata says it immediately. `references@0.95` carries **`metadata.relationshipType`** and
`importedBinding*`; `references@0.8` carries neither.

```
kind @conf                        rows  resolved  resolve%
unlabelled @conf=0.8               248       248     100.0%   ← the 0.8 band, ALL of it
type_alias @conf=0.95               30        10      33.3%
type_argument @conf=0.95           101        29      28.7%
declared_type @conf=0.95           151        20      13.2%
cast_target @conf=0.95              12         1       8.3%
return_type @conf=0.95               3         0       0.0%
```

**The split is not a confidence gradient at all — it is `0.8 = "a member/field read"` and `0.95 = "a TYPE
annotation"`.** A field read names a member the repo declares, so it resolves. A type annotation names `Array`,
`HeadConfig`, `Partial<…>` — **types that come from lib.d.ts and vue's own `.d.ts`, which an in-project name set
does not publish.**

**So `confidence` here is a proxy for relation KIND, and the kind predicts resolution far better than the number
does** — the kind's spread runs 0% to 100% while the band only carries two values. **The band is not measuring
certainty; it is encoding a distinction that should have its own label.**

## What this means, and what it does not

**It does NOT mean the rows are wrong.** Every one of these rows is a correctly-emitted reference; the 0.95 rows
name real types the project does not declare in-tree, which is a fact about the corpus (a Vue app's types live in
its dependencies), not a defect in emission.

**It DOES mean the doc must not tell a consumer to threshold on confidence for `references`.** That instruction
would invert the result. The correct consumer guidance is: **filter on `metadata.relationshipType`**
(`type_alias`/`type_argument`/`declared_type`/`cast_target`/`return_type` are type-position reads that usually
name out-of-project types; unlabelled is a member read that usually resolves).

**And it is the same class as the `calls` constant, one layer down.** `calls` emitted ONE value so the band
carried no information; `references` emits TWO values that encode a relation-kind distinction — **in both cases the
number is not a confidence.** The difference is that `calls`' constant is a defect and `references`' two-value
encoding is a *misplaced* one: the information is real, the column is the wrong place for it.

## Lane state after this

**vue's four open items are now all closed or fully characterised:**
- `calls` confidence constant — **named with emission sites** (needs the callee-leaf binding result)
- `uses`/`references` band informativeness — **measured, and the answer is an INVERSION with its cause** (this page)
- `otherUnresolved` reconciliation — **1,160 published / 628 real, 1.85x** (`PASS3-VUE-RECONCILE.md`)
- Cross-language — **remains open**; svelte and julia both have positive results to model against
