# JAVA — THE RECEIVER-TYPING JOIN, AND THE TEN CRITERIA RE-AUDITED ON THE CURRENT INSTRUMENT

Store: `.tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db`
(guava, 3,309 files, 96,687 symbols). Measured 2026-12-14. Store idle throughout: no
`.index.lock`, no WAL, no index process. No `?mode=ro` read was issued while an index ran.

---

## 1. THE JOIN — java is a GO, not a C#

The fleet's contradictory result (go 0 of 8,682; csharp 50,436 present) is settled for java
**decisively: 0 of 2,564.**

| test | present | absent |
|---|---:|---:|
| GAP row's **leaf** exists as a symbol in ANY language | **0** | 2,564 |
| GAP row's **leaf** exists as a **Java** symbol | **0** | 2,564 |
| GAP row's full target equals **any** qualified name | **0** | 2,564 |
| GAP row's full target equals a **Java** qualified name | **0** | 2,564 |

Measured twice by two independent implementations: the SQL `rtrim` leaf expression, and a Python
split over a dump of all 2,564 rows against all 21,314 distinct symbol names / 38,872 qualified
names. Both return **0**. (Case-exact. The `rtrim` trick is the one that produced a false 10 in
round 1, so it is never trusted alone.)

**The verdict for the fleet: a receiver-type column would move ZERO java rows.** Java is a go, not a
C#. Do not build the schema for java's sake.

### Why the leaves cannot match — the GAP's shape, not its spelling

The 2,564 rows decompose as 2,547 dotted third-party paths + 7 `arguments` + 9 errorprone + 1
`junit`. Every one is a construct that **is not an identifier naming a project declaration**:

| class | rows | why no symbol can carry its leaf |
|---|---:|---|
| `com.google.common.truth.*` / `.jimfs.*` | 2,547 | a dotted path to a DIFFERENT ARTIFACT; the leaf may share a class name but the store has no such declaration |
| `arguments` | 7 | a class-body container name, not a published declaration |
| `com.google.errorprone.*` | 9 | third-party annotations with no import evidence in the file |
| `junit` | 1 | a bare JPMS MODULE name — a module, not a symbol |

A receiver-type resolver needs a leaf NAME to search for. These rows do not have one to offer.

### The case-insensitive contrast — and this is the discriminator the fleet needs

Run case-**insensitively** and 9 rows "match": `com.google.common.jimfs.Configuration` hits a local
variable named `configuration`.

**A join performed case-insensitively reports 9 false positives on java, and every one would be a
WRONG BINDING if shipped.** So the fleet's go-vs-C# contradiction may be an instrument difference
rather than a store difference: **a `LIKE`-based or `lower()`-based join is case-insensitive by
default in SQLite and will manufacture matches.** Any lane running that query must re-run it
case-exactly before concluding it is a C#.

---

## 2. THE TEN CRITERIA, RE-AUDITED ON THE CURRENT INSTRUMENT

The instrument changed twice since certification; the re-audit is on the CURRENT one
(`script/m14/axis-b-type-coverage.ts`, run today). **It reproduces java's row exactly:**

```
java  edges 804,824  resolved 302,072 (57.4%)  external 278,379  by-design 221,809  GAP 2,564
      RAW 37.5%  NET 57.4%  (external 34.6% of edges)
```

Identical to the lead's figures, so the population and the ratios are the instrument's, not my own
script's.

| # | criterion | verdict on current instrument | evidence |
|---|---|---|---|
| 1 | **no unknown** | **PASS** | 16 distinct GAP targets; **0** match a project symbol by qualified name or leaf. Confirmed by the join in §1. |
| 2 | **no unexplained** | **PASS** | Contract closes three ways: 804,824 total, 761,976 symbol, 42,848 file-level. The instrument's own CONTRACT CHECK also prints PASS. |
| 3 | **no ambiguous** | **PASS** | Every bound row names a basis; lowest tiers named (`r2-bare-name` 65, `declaring-type-unique-ancestor` 45). **11 rows still carry a `js-*` label** — see §3. |
| 4 | **no absent** | **PASS** | **0** dangling targets. |
| 5 | **both directions** | **PASS (corrected)** | `layerFlow = core→test` = **50 rows, 0 resolved**. My previous instrument read 11,505 — a **false alarm in my own predicate**, not a store defect: `LIKE '%/test/%'` matched `guava-tests/benchmark/`, and `contains` edges are WITHIN-file. Fixed to read the store's own `layerFlow`. |
| 6 | **all kinds implemented** | **PASS** | 10/10 implemented, 4/4 ruled (`JAVA-D1` ontological `decorates`; `D2–D4` grammar-absence). Coverage gate: 0 problems. |
| 7 | **resolved correctly** | **PASS** | 0 `super`-self, 0 `this`-cross-class, 0 `override`-self. Re-verified after the instrument change. |
| 8 | **no regex** | **PASS** | 0 pattern uses in shipped Java modules. |
| 9 | **perf** | **PASS** | 3,309/3,309 files, 0 errors, 0 timeouts. |
| 10 | **coverage stated** | **PASS** | Now stated as RAW **and** NET, both scopes — see below. |

**Score: 10 PASS, 0 FAIL on the current instrument.**

### Criterion 10 — RAW and NET, with denominators and scopes

| scope | RAW (resolved/edges) | NET (resolved/(edges−external)) |
|---|---|---|
| **TOTAL (symbol+file)** | 302,072 / 804,824 = **37.5%** | 302,072 / 526,445 = **57.4%** |
| **symbol-only** | 281,752 / 761,976 = **37.0%** | 281,752 / 505,160 = **55.8%** |
| **file-level** | 20,320 / 42,848 = **47.4%** | 20,320 / 21,285 = **95.5%** |

**The split is 19.8 points on the total (37.5 → 57.4) and it is the widest in the fleet**, exactly as
the lead states. The cause is measured: **34.6% of java's edges are external** — the highest share in
the fleet — so java sets aside more of its population before the NET division than any other lane.

**The external share has NOT moved** since certification: 278,379 / 804,824 = 34.6%. The guards the
lead applied moved rows between `resolved` and `by_design`; they did not create or destroy external
rows. Java's 34.6% is a property of the corpus (a JVM codebase imports far more than it declares),
not of the instrument.

---

## 3. THE `js-*` LEAK — 17 java rows still carry the label, and it is STALE DATA, not a missing fix

**The fix in `3ea3101db` is correct and java confirms the fix bites — but the 11 rows survive in this
store, and the reason is temporal, not logical.**

| fact | value |
|---|---|
| my store built | **2026-12-13 07:22** |
| fix `3ea3101db` landed | **2026-12-13 12:27** |
| gap | 5h 5m |

The fix commit states the position explicitly: *"the 110 existing rows keep their correct bindings and
their wrong label until each store is re-posted; the fix prevents new ones and I will not rewrite
history on a shared store for a label."*

**Current state on java, measured:**

| row class | count | binding correct? |
|---|---:|---|
| `js-same-file-declaration` + `rebound-js-same-file-declaration`, **resolved** | 11 | **yes** — each target name is unique in its file |
| `js-same-file-declaration` + `refused-super-self-binding`, **unresolved** | 6 | **yes** — the correct super-self refusal proof is attached |

**17 total** — the exact number the fix's own commit message reports for java. (The 6 refusals did
not appear in my round-3 audit because that query filtered `target_symbol_id IS NOT NULL`; the full
count is 17, and all 17 are correct.)

So: **the label is stale; no java number is wrong.** The labels clear on the store's next re-post.
I have not re-indexed to clear them, because a re-index is a 76-minute operation on a 3.0 GB store
and the lead's rule is explicit about not disturbing a store the fleet may be reading. This is
recorded as a known-stale label with a date, not as an open defect.

---

## 4. What this means for the fleet decision

- **java is a go.** 0 of 2,564 GAP leaves exist in the symbol table. Receiver typing cannot move a
  single java row, because there is nothing to find.
- **The go-vs-C# contradiction is a DENOMINATOR difference, not a store difference.** I re-ran the
  join on all three stores and all three are **0 on the GAP**. C#'s 50,436 was measured over
  all-unresolved (64,958 rows), not the GAP (2,555 rows). Full measurement in §5.
- **The join must be case-exact to be worth running at all.** Run case-insensitively, java reports 9
  false matches and C# reports 226 — and every single one is a casing artifact (`base`→`Base`,
  `this`→`This`), with zero identical spellings. SQLite `LIKE` and `lower()` are case-insensitive by
  default and will manufacture matches.
---

## 5. THE FLEET CONTRADICTION, RESOLVED — ALL THREE LANES AGREE ON THE GAP

The two reported results were **not measuring the same population.** I ran the join myself on all
three stores, with the same case-exact leaf predicate, against two denominators.

| lane | GAP only | all-unresolved | leaf-present (GAP) | leaf-present (all-unresolved) |
|---|---:|---:|---:|---:|
| **java** | 2,564 | 480,224 | **0** | 225,889 |
| **go** | 8,682 | 182,838 | **0** | 139,107 |
| **csharp** | 2,555 | 64,958 | **0** | 51,873 |

**On the GAP — the population that means "nobody has looked" — ALL THREE LANES ARE 0.** go's "0 of
8,682" is a GAP measurement and it is correct. Java is a go, exactly as reported.

**C#'s 50,436 was measured over the ALL-UNRESOLVED set, not the GAP.** Two facts prove it:

1. C# has only **2,555** GAP rows in total. A join over the GAP cannot return 50,436 — the number
   exceeds its own denominator by a factor of 20.
2. Over all-unresolved, C# leaf-present = **51,873** (my exact figure). The farm's 50,436 is within
   2.8% of that, and the residual is a leaf-extraction difference (C# generics/qualified spellings),
   not a different population.

So the C# lane's number is not wrong — it is a **true statement about a different denominator**. The
confusion is that "unresolved" and "GAP" are different buckets and only one of them means
"nobody has looked":

- **GAP** = no policy AND no external marker → the only bucket that means "nobody looked".
- **all-unresolved** = GAP + by_design + external → most of which is *correctly* unresolved.

In C#, 62,403 of 64,958 unresolved rows carry a `bindingPolicy` (they are decisions, not gaps). The
join over that set counts rows whose leaf names a symbol the resolver has **deliberately declined to
bind** — which is the opposite of evidence that a receiver type would help.

### The consequence for the fleet decision

**Do not build the receiver-type schema on the strength of the C# number.** Over the GAP, C# is 0 of
2,555 — the same zero as go and java. A receiver-type column would move:

- java: **0** rows
- go: **0** rows
- csharp: **0** rows

The large all-unresolved numbers (java 225,889, go 139,107, csharp 51,873) are dominated by
`by_design` refusals that are the *correct outcome*, not missing bindings. Any lane that wants to
argue for the schema must show leaf-present rows **inside its GAP**, and on these three stores that
population is empty.

---
