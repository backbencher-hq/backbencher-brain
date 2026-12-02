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
