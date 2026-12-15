# FOUR WAYS A FIX LOOKS LANDED AND IS NOT — a pre-claim checklist

Every item here was hit first-hand in this lane during one round (2026-12-14/15). They are ordered by
how far along they let a fix travel before the false positive appears, and each one carries the
measurement that exposed it, so a future lane can recognise the shape rather than memorise the story.

**Run this before writing any sentence that contains the words "landed", "fixed", or "resolved rose".**

---

## 0. The claim you are about to make

A fix is landed only when a **number moved in the right direction, in the store, measured after a run
that contained your code**. Everything below is a way that sentence can be false while every
intermediate step looks correct.

---

## 1. THE MARKER IS WRITTEN AT PARSE TIME AND `--post` DOES NOT RE-PARSE

**Shape:** you change an analyzer's emission logic, rebuild, run `--post`, and the population does not
move. Nothing errors. The store simply still contains the old boolean.

**Measured (JavaScript, 2026-12-15):** a host-global receiver was emitting
`javascriptUnresolvedReceiver: true` unconditionally — including on rows where the analyzer had just
*proven* the receiver is a language-provided global — and the withdrawal pass selects on that marker alone.
Fix verified by direct probe (0 of 10 marked unproven, previously 10 of 10). One full `--post`
(11 phases ✓, 1796s): **2,568 rows unmoved.**

**Why:** the marker is a boolean written during **parse** and stored on `brain_relationship.metadata`.
`--post` re-runs *derived* phases; it never re-reads source. No post-time pass recomputes that boolean.

**Proof it is parse-era, not just stubborn — use the timestamps.** Every affected row carried
`inferredAt` = `1797143746833`–`1797144060214`, i.e. **Dec 14 parse time**, none from the 03:07–03:37
post. That is the cheapest discriminator available and it needs no re-run.

**Contrast that makes it airtight:** a *post-time pass* changed in the same commit **did** land in the
same post (`contains` 23,284 → 23,542). Two fixes, one post, one landed.

**The check:**
```sql
-- are the affected rows' timestamps from THIS run or from the parse?
SELECT MIN(json_extract(metadata,'$.inferredAt')), MAX(json_extract(metadata,'$.inferredAt'))
  FROM brain_relationship WHERE <your policy/marker predicate>;
```
If the range predates your run, **your fix is not in the store** — it needs a re-parse (`--force` or a
targeted reparse), not another post.

---

## 2. `runBoundedPostProcessing` vs `runPostProcessing` — TWO ENTRY POINTS, ONE REACHABLE

**Shape:** you wire your pass next to a similar one, inside a function you did not verify is on the
path you intend to exercise. The pass is correct, unit-tested and binds when called directly — and is
never called.

**Measured (JavaScript, 2026-12-15):** `applyFileLevelContainsBinding` was wired at line 8,573 inside
**`storeResults`**. `--post` calls **`runPostProcessing`** directly (`src/cli/index.ts:154`) and never
reaches `storeResults` for containment. One post (11 phases ✓, 1802s) bound **zero**; policy marker on
**0 rows**; the same committed module bound **258/258** when called directly against a copy.

**This file already documents the trap twice, and both warnings were about exactly this:**
- ~line 12463 — *"r1 SCOPING MUST RUN HERE … NOT IN `storeResults` … It shipped wired into
  `storeResults` … and was therefore a NO-OP in the product while being correct as a function."*
- ~line 13089 — *"JAVA GUARDS 1 AND 2, MOVED HERE FROM `storeResults` WHERE THEY WERE INERT … they
  scanned an unbound table and withdrew ZERO on every pipeline run while their own unit tests and
  direct calls passed."*

**The check — do this BEFORE writing the call, not after:**
```bash
grep -n "yourPassName" src/ast/parallel-indexer.ts        # where is the call?
# then find the enclosing function of that line and ask: is it storeResults,
# runPostProcessing, runBoundedPostProcessing, or indexProjectParallel?
grep -n "export async function runPostProcessing\|export async function runBoundedPostProcessing\|export async function storeResults" src/ast/parallel-indexer.ts
```
`--post` → `runPostProcessing`. `--changed`/`--resume` bounded paths → `runBoundedPostProcessing`.
Choosing an anchor by **proximity to a related pass** is how this happens; choose it by **which entry
point reaches it**.

**Corollary that cost a second round:** a policy written by a function `--post` never reaches can still
be *cleared* on the post path, because any later pass that **rebinds** a row rewrites its metadata and
drops the stale policy. Measured: one post cleared **2,928** `refused-field-access` rows and all 2,928
came back bound. So "unreachable writer" does not mean "untouched rows" — see §4.

---

## 3. THE INNER JOIN THAT HIDES A WHOLE POPULATION FROM A LANGUAGE-PARAMETERISED MODULE

**Shape:** an existing module already does what you need and takes a `languages` parameter, so you
call it with your language and it returns success — having seen nothing.

**Measured (JavaScript, 2026-12-15):** `typescript-field-access-restore.ts` is language-parameterized
(`languages: readonly string[] = ["typescript","tsx"]`), so `["javascript","jsx"]` looks like the whole
fix. Its SELECT contains `JOIN brain_symbol ss ON ss.id = r.source_symbol_id`. On the React store
**1,334 of the 1,768** unbound `refused-field-access` rows are **FILE-LEVEL**
(`source_symbol_id IS NULL`) — invisible to that inner join. **Reachable by the existing module: 0 of
the 799 restorable rows.** That zero is the finding.

**The same blindness appeared twice more in this lane:** `applyContainmentRepair` (`JOIN brain_symbol
ss ON ss.id = r.source_symbol_id`), and the ranked `contains` pass
(`AND r.source_symbol_id IS NOT NULL`). Both blind to file-level rows, for the same structural reason.

**The check:**
```sql
-- split your target population by source-symbol presence FIRST
SELECT CASE WHEN source_symbol_id IS NULL THEN 'file-level' ELSE 'symbol-scoped' END k, COUNT(*)
  FROM brain_relationship WHERE <predicate> GROUP BY 1;
```
If any of your population is `file-level`, then **every** resolver that inner-joins `brain_symbol` on
the source side is blind to it, and reusing one restores zero. File-level rows carry their source in
the **row id's own `:rel:file:<path>:` anchor** — parse it (and reuse the instrument's proven
`sourcePathFromRowId` shape rather than inventing a regex; a first cut of mine anchored on an
identifier-shaped name and silently rejected real declarations named `0x0204`, failing 2 of 3 planted
rows).

**A near-miss worth stating:** a path resolved from the row id must be validated against the store's
real file list. An in-memory `path → fileId` map does that in O(1) — and a path that is not a real
project file finds no entry, **so nothing can be invented**. A performance fix that also closes a
fabrication route is two fixes.

---

## 4. YOUR TRIPWIRE FIRES AND THE DELTA IS 88% SOMEONE ELSE'S WORK

**Shape:** you assert "`resolved` rose by N, therefore my fix landed". `resolved` is a **global**
column. Any other pass that runs in the same post moves it too.

**Measured (JavaScript, 2026-12-15):** post moved `resolved` **+3,190** against a designed +258. Rather
than reporting it, I diffed every newly-bound row by `bindingBasis` against a pre-post backup:

| attribution | rows |
|---|---:|
| `structural-declared-both-ends` (relationships rewrite phase) | 2,265 |
| `owner-member` (relationships rewrite phase) | 637 |
| **mine** (contains 258 + uses/calls 30) | **288** |

**2,902 of 3,190 — 88% — was pipeline work.** A lane reporting +3,190 as its own would have been
believed, and would have been wrong.

**The check — take a backup BEFORE every post, then attribute:**
```bash
sqlite3 "$STORE" ".backup '$BACKUP.db'"      # before the run
# after the run, diff row-level target_symbol_id before vs after and GROUP BY bindingBasis
```
Never attribute a global delta to your change without a row-level diff. The corollary is equally
important: **a relabel must not move `resolved`** — if a pass moves rows between buckets, assert
`resolved` is unchanged and let the assertion fail in **both** directions, not just the one you hope
for.

---

## 5. THE STANDING ACCEPTANCE RITUAL

Run in this order. Each line can fail independently and a fix is not landed until all pass:

1. **Contract closes.** `resolved + external + by_design + GAP = edges`, exactly, on the post-run store.
2. **`resolved` moved by the amount your pass claims** — and if it moved more, **diff it** before
   crediting it (§4).
3. **GAP moved or was explicitly expected not to.** Say which. A correctness fix that moves only
   `by_design`→`external` is not a coverage win and must not be reported as one.
4. **Your pass's own counter agrees with the store.** If the module reports `restored: 799`, the store
   must show exactly −799 in the policy population. A disagreement means it ran twice, or partly.
5. **The store is not mid-write when you measure it.** The store's own `.index.lock` is the
   completion signal — not the fleet lock. Never poll a store with `sqlite3 ?mode=ro` while a re-index
   is running (this has destroyed a store in this campaign). `stat` the WAL instead.
6. **Idempotence, by re-running.** Eligibility requires both the policy/marker **and** a NULL target,
   so a second run must select nothing. Assert it, do not reason about it.

---

## 6. FALSIFIER DISCIPLINE — THE TWO FAILURES THAT PROVED THE FALSIFIER WORKED

A falsifier that cannot fail is worthless. Both of these were caught **before** commit:

- **Self-test against the unfixed store first.** For every pass in this lane the falsifier was run on a
  pristine copy and had to report `PASSES = false` (the should-bind plant still unbound). Only then was
  the pass applied and the falsifier required to flip to `true`. If it passes *before* the fix, it is
  not testing the fix.
- **Plant both directions, always.** A row that **must** bind (unique same-file declaration, carrying
  the policy) and a row that **must not** (name declared nowhere in that file, or declared twice and
  therefore ambiguous). A falsifier that only proves the positive half is half a falsifier.
- **Assert against the exact expected symbol id**, not merely "not null". Plant B in the contains work
  was asserted to bind `...:dom.js:0x0000:2285` and did; "non-null" would have accepted a wrong target.

---

## 7. THE THREE INSTRUMENT ERRORS THAT PRODUCED NUMBERS

Recorded because each one **reported a plausible number**, and plausible is the dangerous failure mode:

1. **Counting resolved rows as GAP.** A join returned **73,613** where the true GAP was **19,558** —
   caught only by checking the total against the known GAP before reading any percentage.
2. **Comparing JSON booleans with `=== 1`.** JSON `true` is not `1`, so a census reported
   `fieldAccess 0` / `bareRead 0` across 11,521 rows. Caught because a zero that clean is not credible.
   Corrected to `=== true || === 1`, after which 10,780 bare reads appeared.
3. **Measuring a rate without its denominator.** A "0 rows pass" result was measured over **295** rows
   when the population was **2,832**. The fix is procedural: **print the denominator beside every
   count**, every time.

**And the most expensive false premise of the round:** *"74.8% of withdrawn rows name a project
declaration"* was a **false positive** — `toBe` is declared exactly once in a fixture and is named by
**6,785** rows. **A generic name is ALWAYS declared somewhere.** Name-existence is not evidence; the
proof rule must be *exactly one declaration in the SAME file*, which collapsed the same population from
8,012 to **318**.

---

## THE ONE-SENTENCE VERSION

**A fix has landed when a number moved, in the store, on the intended entry point, after a run that
contained the code, and the movement survives a row-level diff against a pre-run backup.**
