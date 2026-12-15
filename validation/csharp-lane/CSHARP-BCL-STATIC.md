# C# — THE BCL STATIC-TYPE CLASS: 369, not 354

Store: `.tmp-csharp-lane/bb-head/projects/7353af29…/brain.db`
Corpus: `.corpus2/newtonsoft`, commit `52fa3aef`, 951 `.cs` files
Backup: `.tmp-csharp-lane/backup/pre-bcl.db`

---

## 0. THE ACCEPTANCE TARGET WAS WRONG, AND THIS IS WHY

The lead set `Δexternal == 354`, derived from my own R15 figure: 375 BCL qualifiers, 21 refuted,
354 survivors.

**The 21 refutations do not hold.** All 21 were `Task`, and the refutation was a NAME-EXISTENCE test —
"the project declares a type called `Task`, so `Task.FromResult` might be it". Measured, that test is
wrong twice:

1. The project's only `Task` class is in
   `Src/Newtonsoft.Json.Tests/Schema/JsonSchemaGeneratorTests.cs`, namespace
   **`Newtonsoft.Json.Tests.Schema`**. The call sites are in
   `Src/Newtonsoft.Json/JsonReader.Async.cs`, namespace **`Newtonsoft.Json`**, which has no `using`
   of the test namespace. **The project's `Task` is not visible from any of them.**
2. That project `Task` declares only `DataFlowTasks` and `BulkInsertTask` — **never `FromResult`**.

So the correct refutation is **VISIBILITY**, not existence — the same correction R14 made for `value`.
Under a visibility test the refutation count is **0**, and the population is **369**.

**Name-existence is not visibility. A name is not a type.**

---

## 1. MEASURED ON THE STORE

| | rows |
|---|---:|
| GAP rows carrying a dotted call expression | 1,952 |
| … whose qualifier is one of 26 BCL static type names | **375** |
| (A) refuted — a project TYPE of that name **visible** from the calling file | **0** |
| (B) refuted — the calling file declares a symbol of that spelling | **6** |
| **survivors / DECLARED** | **369** |

The 6 guard-(B) refusals are the C# "color color" rule at work, and they are all real:
`Encoding` 5 (a property or method of that name in `XmlNodeConverter.cs`,
`XmlNodeConverterTest.cs`, `JsonTextWriterAsyncTests.cs`, `BsonBinaryWriter.cs`), `Guid` 1 (an enum
member in `ConvertUtils.cs`). A field/property/method named `Encoding` shadows the type name in
simple-name resolution, so those rows must stay unresolved rather than be declared.

**MEASURED ON PROBE** (`probe/bcl3.db`): `scanned 375 · declared 369 · refutedVisibleType 0 ·
refutedShadow 6 · Δexternal == 369 · Δresolved == 0`.

**Δresolved == 0 is correct and asserted** — this pass writes `isExternalTarget`, never
`target_symbol_id`. It is a RELABEL, not a rebind, unlike the 677.

---

## 2. FALSIFICATION

| arm | result |
|---|---|
| claimed rows whose call expression is ON the row's own line | **369 / 369 = 100.00%**, 0 off |
| negative control: claimed rows whose type IS visible to the caller | **0** |
| negative control: claimed rows shadowed in their own file | **0** |

Source oracle: of the 26 BCL names, the corpus declares only `Task` as a type anywhere, and that
declaration is not visible from any deeper call site.

---

## 3. A PASS THAT COULD NOT FINISH — and how it was fixed

The first implementation loaded the visibility map for EVERY C# file and the type→namespace map for
EVERY project type, to answer 375 questions. On the 518 MB store it ran past the timeout (exit 124)
twice. **A pass that cannot finish is not a pass.**

Fixed by scoping both maps to the ~102 files that actually contain a candidate, and to the 12 BCL
names in play. The pass now completes in seconds. This is recorded because it is the same class of
defect as the NUL-byte separator: correct logic, fatal implementation, and the symptom was a
*timeout* rather than a wrong number.

---

## 4. STATUS — MEASURED vs PROJECTED

| number | status |
|---|---|
| 375 candidates, 369 survivors, 6 shadow refusals | **MEASURED ON PROBE** |
| 369/369 on-line, both negative controls 0 | **MEASURED ON PROBE** |
| Δexternal == 369 in the STORE | **NOT YET — post blocked by a live lock** |

The post was refused twice this round: `go-post4` took the fleet lock at **08:14:57**, one second
before my build finished, and held it past 08:30. My store carries no `.index.lock`, but the fleet
mutex is fleet-wide and correctly refused.

PROJECTED store row after the post (do NOT enter in the fleet table until measured):

```
edges 108,258 · resolved 44,166 (UNCHANGED) · external 12,555 + 369 = 12,924
by_design 49,209 − 369 = 48,840 · GAP 2,328 (UNCHANGED)
```
RAW stays **40.80%** (a relabel cannot move it — that is the assertion).
NET **52.39% → 53.04%**.

---

# MEASURED — the post ran. 369 exact, resolved unmoved. And one acceptance line was wrong.

Run: fleet lock acquired cleanly (`free` → `csharp-bcl-post`, token released after), backup at
`.tmp-csharp-lane/backup/pre-bcl-post.db`, `--max-old-space-size=4096`,
`BB_EMBEDDING_DISABLED=1`, EXIT **0**, all 11 phases `✓`, `PRAGMA quick_check` = **ok**.

```
csharp bcl static external: declared 369 of 375 (visible-type refuted 0, shadow refuted 6)
```

## The acceptance, criterion by criterion

| criterion | required | **MEASURED** | verdict |
|---|---:|---:|---|
| Δexternal | **369 exactly** | **+369** | **PASS** |
| Δresolved | **0 exactly** | **0** | **PASS** |
| GAP | 2,328 unchanged | **1,959 (−369)** | **DID NOT HOLD** |
| by_design | 49,209 → 48,840 | **49,209 (0)** | **DID NOT HOLD** |
| RAW | 40.80% unchanged | **40.80%** | **PASS** |
| NET | 52.39% → 53.04% | **52.39% → 52.74%** | **DID NOT HOLD** |

Full measured row:

| edges | resolved | external | by_design | GAP | residual |
|---:|---:|---:|---:|---:|---:|
| 108,258 | 44,166 | **12,924** | 49,209 | **1,959** | **0** |

## Why GAP moved and by_design did not — and it is MY error, not the pass's

The BCL pass filters `json_extract(metadata,'$.bindingPolicy') IS NULL`. **That predicate defines the
GAP**, so the pass draws its 369 rows out of the GAP by construction. The candidates were *always* GAP
rows — R15 measured them as "GAP rows carrying a dotted call expression: 1,952".

**So GAP −369 is the correct behaviour.** The acceptance line said GAP unchanged and by_design −369,
and that line came from **my own R15 projection**, where I wrote
`by_design 49,209 − 369 = 48,840`. That projection was wrong: the 369 were never in by_design.

The lead accepted that projection on my say-so, so the faulty line is mine. The two criteria that
matter for soundness — `Δexternal == 369` exactly and `Δresolved == 0` exactly — both passed, and
RAW did not move, which is the proof this is a relabel.

## Falsification on the MEASURED store

| arm | result |
|---|---|
| claimed rows citing the call expression on their own line | **369 / 369 = 100.00%**, 0 off |
| claimed rows that are RESOLVED (must be 0 — relabel) | **0** |
| negative control: type visible to the caller | **0** |
| negative control: shadowed in the caller's own file | **0** |
| whole-population checker | **1 WRONG of 39,429 = 0.003%** — no new wrong rows |

## Final GAP composition — every class named

| class | rows | blocker |
|---|---:|---|
| qualifier is a **local/receiver** | 1,745 | needs `local_declaration` tracking + scope + `var` inference |
| **no call expression** in the store | 177 | nothing to classify from |
| qualifier is a project TYPE | 8 | needs scope check (locals shadow type names) |
| **GAP total** | **1,959** | |

RAW 40.80% · NET **52.74%**.
