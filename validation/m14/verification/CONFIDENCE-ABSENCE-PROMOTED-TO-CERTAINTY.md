# ★ THE STORE PROMOTES AN ABSENT CONFIDENCE TO MAXIMUM CERTAINTY — found by the svelte lane in pass 3

**`src/ast/parallel-indexer.ts:6486`** — the INSERT that writes every relationship in the product:

```ts
rel.confidence || 1.0,
```

**An absent `confidence` is stored as `1.0`.** Not `0`, not `null`, not a sentinel — **the maximum possible
certainty**, indistinguishable from a row the analyzer was completely sure of.

Found by the svelte pass-3 lane while auditing the confidence column, and verified by the Lead at the source line.
**It is the root cause under the defect I fixed an hour earlier** (`f52c16cf4`, 16 CSS emitter sites omitting
confidence), and it makes that class far more serious than "a field is missing".

## What it means, precisely

`confidence` is declared optional (`src/ast/types.ts:332`: `confidence?: number`). Three consequences compose:

1. **Type-legal omission.** An emitter that forgets the field compiles clean and no reviewer sees it.
2. **Silent promotion at the store.** `|| 1.0` turns the omission into **certainty**. `||` also promotes a
   legitimate `0` — and `0` is the value that would most honestly mark "no confidence at all".
3. **Nothing downstream can tell.** The graph, the gates, the evidence pages and every consumer read `1.0` and
   have no way to ask "was this stated, or defaulted?"

**So the failure mode is: an analyzer that guesses and forgets to say so is published as an analyzer that is
certain.** That is the precise opposite of the honesty contract this campaign has been enforcing for four waves,
and it is invisible to every gate — because every gate checks the stored value, and the stored value is always
a valid number.

## Why this is the same class as the three other defects this wave

| defect | the shape |
| --- | --- |
| `otherUnresolved` sums `bindingVerified` | a **RESOLUTION** reported in a column named for **unfinished work** |
| `isEmitName` unreachable behind a claiming branch | a **guard** that exists, is called, and can never fire |
| 16 CSS sites omit `confidence` | a **field** whose absence is type-legal and therefore silent |
| **`rel.confidence \|\| 1.0`** | **an absence PROMOTED to a claim** |

**All four are arithmetically valid, semantically wrong, and unable to fail any gate — because every gate
checks a property that is TRUE.**

## The `||` is also wrong for a stated zero

`||` promotes `0` as well as `undefined`. A row marked `confidence: 0` — "I have no confidence in this" — is
stored as `1.0`. **`??` would be the correct operator for a default**, and no default at all would be more
honest still: a `NULL` is a state a reader can see, while a `1.0` is a state a reader must trust.

## NOT fixed in this commit, and why

**Changing this line re-bases every confidence figure in every lane's artifact**, including the four waves of
ledgers this campaign has published, and it lands while lanes are writing to those files. **That is the same
reasoning that kept the `otherUnresolved` rename deferred** — and it is now the second schema-level defect found
this wave that is real, verified, and **deliberately left for a unit of its own.**

**What this commit does instead:** names it, locates it to the line, records the three-way composition that
makes it silent, and states the recommended fix for whoever takes the migration:
```ts
rel.confidence ?? null,     // a NULL is a state a reader can SEE; 1.0 is a claim they must TRUST
```
plus a NOT NULL migration pass that distinguishes "stated" from "defaulted" for rows already stored.

**A defect recorded at its line is a defect the next reader can fix. A defect fixed mid-flight by one lane,
across eight lanes' artifacts, is a defect that breaks the comparison it exists to enable.**

---

## ★ RECONCILIATION — the svelte lane measured `ABSENT 0` five times, and it is right: I had already fixed it

The svelte pass-3 lane could not reproduce the 8 no-confidence rows on **five populations** — a contiguous
120-file prefix (2,184 edges), the gate's own stride-120 draw (925), repo `svelte` (19,634), repo
`shadcn-svelte` (25,531), and the **whole 6,147-file population (45,169)** — and it did the right thing rather
than declaring victory: **it proved its detector could fire first** (six planted cases: a number, a 0-free
number, `undefined`, `null`, `NaN`, string `"0.9"` — all six distinguished), then reported the negative as
**unreproducible** rather than "fixed", because no artifact, population or instrument existed behind the original
number.

**The ordering explains it, and I had to check the commits rather than assume:**

```
f52c16cf4   18:25:01   my fix: 16 CSS emission sites + the HTML seam
5a2de859f   18:28:37   svelte3's census: ABSENT 0 on every population
```

**My fix landed 3 minutes before its census began.** The rows it could not find were the two I had just closed:

```
references  .metric        -> --heat   (benchmarking/compare/results.template.html, a <style> block)
references  .metric::after -> --heat   (same file)
```

**And they were CSS rows surfaced through an HTML file, not svelte-analyzer rows at all** — which is why the
lane's emission-site audit found all 12 of `real-svelte-analyzer.ts`'s construction sites setting a top-level
confidence. **Both measurements are correct. Neither is a refutation of the other, and the difference is a
timestamp.**

**The lesson is about the instrument, not the defect:** a lane auditing a live working tree can measure *after*
another agent's fix and reasonably conclude the defect is unreproducible. **A census must record the HEAD it ran
at, or its negative is unfalsifiable in the same way pass 1's original number was.** The svelte lane asked for
exactly the right thing — an artifact, a population, an instrument — and the answer is that the artifact existed
and its defect was already gone.

**Its own findings stand and are the pass's best work:** a `rel.confidence || 1.0` store-level promotion
(above), `otherUnresolved` reconciliation proving 3,681 of 14,834 reported rows are resolutions, the 858-at-0.6
class named by emission-site signature (2,553 of 3,463 low rows across six branches) with the verdict that the
column is **honest**, and a **positive** cross-language result — a `<script>`-originated edge landing on line 10
with `sfcLineOffset 5` and `bridge_mechanism: import-path`, with a control showing the flag is derived rather
than hardwired. It also caught its own two instruments being wrong first: a seam probe that put the script on
line 1 (**offset 0 — a check that could not fail**) and a CSS census counting only edges (**0 vs 0 — a zero that
proves nothing**).
