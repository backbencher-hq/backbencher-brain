# C# R15 — THE POST RAN. 677 and 435 both land EXACTLY.

Store: `.tmp-csharp-lane/bb-head/projects/7353af29…/brain.db` — **MEASURED this round**
Corpus: `.corpus2/newtonsoft`, commit `52fa3aef`, 951 `.cs` files
Backup before the run: `.tmp-csharp-lane/backup/pre-arity-measure.db` (517,992,448 bytes)
Run: `with-index-lock.sh csharp-post`, `--max-old-space-size=4096`, `BB_EMBEDDING_DISABLED=1`, EXIT **0**
All 11 derived phases `✓` · `PRAGMA quick_check` = **ok**

---

## 0. THE ACCEPTANCE — both criteria met to the row

| | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| before | 108,258 | 43,489 | 12,120 | 49,886 | 2,763 |
| **after (MEASURED)** | **108,258** | **44,166** | **12,555** | **49,209** | **2,328** |
| Δ | 0 | **+677** | **+435** | **−677** | **−435** |

**`Δresolved == 677` — EXACT.** The lead's acceptance criterion, and the same assertion that proved
the 2,460. **`Δexternal == 435`** — the parent-namespace fix, also exact.

Contract: `44,166 + 12,555 + 49,209 + 2,328 = 108,258`, **residual 0**.

**RAW 40.17% → 40.80%. NET 51.37% → 52.39%. GAP 2,763 → 2,328 (−15.7%).**

Both gains are REAL: unlike arm 3 (a relabel between two unbound buckets), these set
`target_symbol_id`, and `resolved` moved by exactly the number of rows committed.

## 1. The passes, as logged by the run itself

```
csharp overload arity rebind: resolved 677 of 2358 (ambiguous 1300, arity unreadable 380, no match 1)
csharp external declaration: declared 435 of 358 scanned (refuted by an exact project namespace 0,
                             parent-of-project 0, no target 0)
```

`refutedParent` is **0** — the java-rule fix removed the false refusals entirely.

## 2. A FALSE ALARM I CHASED DOWN, recorded so nobody repeats it

Immediately after the run, `bindingPolicy = 'resolved-csharp-overload-by-argument-count'` returned
**0 rows**, while the log said 677 resolved. That is precisely the lead's "count that does not move"
tell, so I did not report the win — I traced it.

**The rows are there.** The indexer's metadata normalisation rewrites `bindingPolicy` after the early
passes, so the marker lives under a different key. Counting by basis finds them:

| `bindingBasis` | rows | resolved |
|---|---:|---:|
| `csharp-overload-arity` | **677** | **677** |
| `csharp-static-qualifier` | 2,460 | 2,460 |
| `r1-qualified-name` | 7,734 | — |

The arity proof text is intact on all 677
(`argument count was read from the cited source line…`). **Lesson for the fleet: query
`bindingBasis`, not `bindingPolicy`, to count a rebind after a real run.**

## 3. FALSIFICATION — on the MEASURED store, not a copy

| arm | population | result |
|---|---:|---|
| arity rows: call expression ON the row's own line | 677 | **677 = 100.00%**, 0 off |
| arity rows: target's OWNER == the qualifier class | 677 | **677 correct, 0 wrong** |
| external parent rows: target name ON the row's own line | 179 | **179 = 100.00%**, 0 off |
| negative control: claimed rows naming a project namespace | 435 | **0** |

Whole-population correctness checker, re-run on the measured store:

| | value |
|---|---:|
| examined, C#-source rows | 40,010 |
| decided | 39,429 |
| **WRONG** | **1** |
| wrong rate | **0.003%** |
| UNVERIFIABLE | 581 (1.45%) |

**677 new bindings produced ZERO new wrong rows.** The single WRONG is the known citation
off-by-one in `FuzzRegressionTests.cs`.

## 4. TASK 2 — the BCL static-type class, measured BEFORE building it

The lead's instruction was to measure whether closed vocabulary holds before building. **It holds,
but the class is larger than my own earlier estimate.**

| test on the 1,952 GAP rows that carry a qualifier | rows |
|---|---:|
| qualifier is a **BCL static type** (wide list: `BitConverter Nullable char Convert Guid TimeSpan Encoding DateTime Task Math String Int32 Double Boolean Byte Object Type Array Console Environment Decimal Single Int64 UInt32`) | **375** |
| … where the project declares a **TYPE** of that name → **REFUTED** | **21** |
| **provable by closed vocabulary** | **354** |
| qualifier is a project TYPE (needs receiver resolution/scope) | 856 |

**Correction to my own R14 figure:** I reported **84**, from a narrower 12-name list. The wider list
measures **375**, of which **21 are refuted** by a project type of the same name (so the naive
"BCL name ⇒ external" rule is *not* sound as stated — the refutation has to be checked per row).
**354 is the provable set. PROJECTED, no pass written.**

### Why the refutation matters more than the yield
21 rows name a BCL type while the project declares a type of that same name. That is the `value`
trap from R14 in a second form: **a name is not a type**. Any BCL pass must carry the per-row
refutation, which is exactly what the 21 rows demonstrate.

## 5. WHAT REMAINS FENCED

| class | rows | blocker |
|---|---:|---|
| qualifier is a project TYPE | 856 | needs scope check (locals shadow type names — `value`/`type`) |
| genuine lowercase locals | ~737 | needs `local_declaration` tracking + scope + `var` inference |
| bare, no call expression | 177 | nothing in the store |

## 6. MEASURED vs PROJECTED

| number | status |
|---|---|
| resolved 44,166 / external 12,555 / GAP 2,328 | **MEASURED** |
| Δresolved 677, Δexternal 435 | **MEASURED** |
| 677/677 and 179/179 on-line, 0 wrong owner | **MEASURED** |
| 354 BCL-prov able rows | **PROJECTED** — measured as a population, no pass written |
