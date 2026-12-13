# C# — COVERAGE: the r1 guard was withdrawing 100% of what it scanned

Store (SHARED, READ-ONLY this round): `.tmp-csharp-lane/bb-head/projects/7353af29…/brain.db`
Corpus: `.corpus2/newtonsoft`, commit `52fa3aef1f2cadcd3a3f874251eddc98d3efbbaa`, 951 `.cs` files
Probe stores (where every new number was measured): `.tmp-csharp-lane/probe/{probe,probe2,combined}.db`
New modules: `src/ast/csharp-r1-namespace-reachability.ts`, `src/ast/csharp-external-declaration.ts` (arm 2)
Wiring: `src/ast/parallel-indexer.ts`, immediately after `applyR1ScopingRefusal`

> **CONSTRAINT HONOURED:** no `bb index`, no `dist/` rebuild. Every number below is either read from
> the shared store (MEASURED) or produced by running the new passes directly against a **copy** of it
> (MEASURED ON PROBE). Nothing is a projection except the final "after re-index" column, which is
> labelled PROJECTED.

---

## 1. THE DECISIVE TEST — 0 / 0 / 0, same as kotlin, go, java

The 10,877 GAP rows were tested against the project key space, using `gapSql()` from
`src/ast/binding-policy-taxonomy.ts` (defined positively, so a NULL cannot defeat it):

| test | rows matching |
|---|---:|
| target is a project symbol's **name** | **0** |
| target is a project symbol's **qualified name** | **0** |
| target's **leaf** is a project symbol's name | **0** |

**0 of 10,877.** Not one row has a candidate inside the project. So the gap is NOT missed
resolution — it is externality that was never declared. The fix is to DECLARE it with a proof.

---

## 2. THE 58,927 by_design, SPLIT BY SPELLING

| `bindingPolicy` | rows | % of unresolved | written by | verdict |
|---|---:|---:|---|---|
| `refused-r1-bare-leaf-unscoped` | 57,152 | 79.71% | **generic** (`parallel-indexer.ts:4568`, `applyR1ScopingRefusal`) | **DEFECTIVE for C# — see §3** |
| *(none — the GAP)* | 10,877 | 15.17% | — | §1 |
| `declared-external-csharp-using-namespace` | 1,892 | 2.64% | **this lane** (previous round) | holds |
| `refused-override-self-edge` | 767 | 1.07% | generic (`override-self-edge-refusal.ts`) | holds — self-edges are not bindings |
| `refused-csharp-private-outside-owner` | 616 | 0.86% | **C# lane code** (`c-family-linkage-refusal.ts`) | holds — C# `private` is owner-scoped |
| `refused-cross-language-leaf` | 314 | 0.44% | generic (`parallel-indexer.ts`) | holds |
| `refused-production-to-test-declaration` | 76 | 0.11% | generic (`multi-lang-type-refusals.ts`) | **OVER-FIRES — see §2b** |
| `refused-non-code-target-language` | 2 | 0.00% | generic (`file-claim-resolution.ts`) | holds |

96.9% of by_design is ONE generic policy. The C# lane itself wrote only 616 of 58,927 (1.05%).

### 2b. `refused-production-to-test-declaration` — 76 rows, over-firing, but not on the axis asked

The lead asked whether this over-fires because newtonsoft has "almost no test files". The opposite is
true: **134 of 951 C# files ARE test files** (`is_test_file=1`), so the corpus is test-heavy, not
test-poor. All 76 refused rows are production → framework-namespace references:

```
Src/Newtonsoft.Json/JsonConvert.cs        references  System.Runtime.CompilerServices  line 39
Src/Newtonsoft.Json/JsonTextReader.Async.cs references System.Threading.Tasks           line 34
```

Their source files are `is_test_file=0` and their targets are NAMESPACES, so the production→test
direction cannot legitimately apply — the rows are being refused for the right *reason name* but with
no test file on either end. **Size: 76 rows (0.07% of edges). Not fixed this round — it is generic
code shared by every lane, and a 76-row class is not the largest provable one.**

---

## 3. THE REAL DEFECT — r1 withdrew 57,152 of 57,152 (100.0%)

`applyR1ScopingRefusal` proves a binding is reachable by decoding the file's import list into a
**module path** and testing it against the target **file's path**. Two lines cause the C# failure:

```ts
} else {
  // a python-style module path: dots are slashes
  base = spec.replace(/\./g, "/")
}
```

A C# `using` directive names a **NAMESPACE** (`Newtonsoft.Json.Serialization`), not a module path.
Dots→slashes yields `Newtonsoft/Json/Serialization`, which can never equal or prefix a real C# path
`Src/Newtonsoft.Json/Serialization/JsonSerializer.cs`. The test fails on **every** row.

**A perfect 100% withdrawal ratio is the tell** — a guard that is right more often than wrong never
produces one. Measured independently:

| measurement | rows |
|---|---:|
| rows the r1 guard withdrew | 57,152 |
| … whose `target_external` IS a real project declaration name | **57,152 (100.0%)** |
| … whose name is declared NOWHERE in the project | **0** |

Corroborating: `brain_import` for C# holds **0** paths containing `/` (5,038 rows, 4,113 dotted) —
the namespace-vs-path mismatch is structural, not incidental. A further **1,077 import rows are
marked `is_external=1` while naming a project namespace** (`Newtonsoft.Json.Serialization`), i.e.
C# import externality is also uncomputed.

### The fix — compare NAMESPACE to NAMESPACE, which is what the compiler does

`src/ast/csharp-r1-namespace-reachability.ts`. A type is visible when the namespace declaring it is
the file's own namespace, or is named by one of its `using` directives. Two guards keep it sound:

- **(a) uniqueness** — exactly ONE visible candidate, else leave withdrawn (a decoy pick is worse
  than an unresolved row);
- **(b) TYPE position only** — a bare `x.Trim()` resolves against the RECEIVER's type, which the row
  does not record. Measured: candidate declarations are `method` 81,819 and `property` 36,267 by
  count, so restoring a bare `Trim` would be a guess about the receiver. `calls` is excluded; only
  `instantiates/extends/implements/decorates/references/uses` → `class/interface/struct/enum/
  delegate/record` are restored.

**MEASURED ON PROBE** (pass run directly against `combined.db`):

| class | rows |
|---|---:|
| **restored** | **6,716** |
| ambiguous (>1 visible candidate) | 4,231 |
| unreachable (0 visible candidates) | 19,449 |
| excluded — member position | 26,756 |
| **scanned** | **57,152** |

---

## 4. FULLY-QUALIFIED INLINE NAMES — `System.IO.File.ReadAllText(...)` needs no `using`

Task 3's class, now provable. Arm 1 keys on `isUsingDirective`, so these rows were invisible to it,
and invisible to the shared arm because the C# analyzer writes no externality marker at all.

**MEASURED** on the 448 dotted GAP rows:

| test | rows |
|---|---:|
| dotted GAP rows | 448 |
| LEAF is a project declaration name (would refute) | **0** |
| namespace prefix CLEAN (outside project tree) → declarable | **192** |
| namespace prefix is a PARENT of a project namespace → refused | 256 |
| inside project namespace space → refused | 0 |

Added as **arm 2** of `csharp-external-declaration.ts`. **MEASURED ON PROBE: 192 declared**
(269 scanned, 0 refuted by leaf, 77 refuted by prefix — the count differs from 256 because arm 1 has
already claimed the rest). The 256 refusals are `System.Runtime.Serialization` (project declares
`.Formatters`), `System.Diagnostics` (project declares `.CodeAnalysis`), `System.Runtime` — genuinely
ambiguous, left in the GAP.

---

## 5. FALSIFICATION — BOTH ARMS, AGAINST CORPUS SOURCE

| arm | population | target name ON the row's own line | false pass |
|---|---:|---:|---:|
| r1 restore, type-position `instantiates/extends/implements/decorates` | 3,889 | **3,889 = 100.00%** | 0 |
| external arm 2 (fully-qualified inline) | 192 | **192 = 100.00%** | 0 |
| external arm 1 (using-directive) | 1,892 | 1,892 = 100.00% | 0 |

**The detector can fail** — negative control: 300 of those rows re-checked with a planted wrong name,
**300/300 rejected, 0.00% false pass**. Seven rows were also read by eye and every one was exactly
right (`class JsonObjectAttribute : JsonContainerAttribute`, `new JsonSerializerSettings {`,
`throw new JsonSerializationException(`, `MemoryTraceWriter traceWriter = new MemoryTraceWriter();`).

---

## 6. CORRECTNESS — 0 new WRONG rows

`verify_csharp_whole_population.py` (pre-existing instrument, reused), on `combined.db`:

| | before | after (probe) |
|---|---:|---:|
| examined | 30,135 | 36,851 |
| decided | 29,709 | 36,270 |
| **WRONG** | **1** | **1** |
| wrong rate | 0.003% | **0.003%** |
| UNVERIFIABLE | 426 (1.41%) | 581 (1.58%) |

6,716 newly restored rows produced **zero** new wrong rows. The single WRONG is the known
line-number off-by-one (`FuzzRegressionTests.cs`: call on 124, cited 123) — a citation defect.

---

## 7. THE CONTRACT — MEASURED (shared store) vs MEASURED-ON-PROBE

`edges = resolved + external + by_design + GAP`, **residual 0** in every column below.

| | edges | resolved | external | by_design | GAP | internal |
|---|---:|---:|---:|---:|---:|---:|
| **MEASURED** (shared store, today) | 101,831 | 30,135 | 1,892 | 58,927 | 10,877 | 29.59% |
| **MEASURED ON PROBE** (both passes) | 101,831 | **36,851** | **2,084** | **52,211** | **10,685** | **36.19%** |
| Δ | 0 | **+6,716** | **+192** | −6,716 | −192 | **+6.60pp** |

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 35,792 | 6,377 | 0 | 27,144 | 2,271 |
| references | 19,177 | 6,671 | 1,892 | 7,229 | 3,385 |
| uses | 15,904 | 4,456 | 0 | 10,083 | 1,365 |
| contains | 13,791 | 13,791 | 0 | 0 | 0 |
| instantiates | 10,017 | 2,899 | 65 | 4,896 | 2,157 |
| decorates | 5,163 | 2,044 | 119 | 1,620 | 1,380 |
| overrides | 1,099 | 332 | 0 | 767 | 0 |
| extends | 727 | 210 | 7 | 465 | 45 |
| implements | 161 | 71 | 1 | 7 | 82 |

Coverage including externals: **31.45% → 38.23%**.

> **The "after" row is MEASURED ON PROBE, not on the shared store.** The shared store is untouched
> this round (verified: resolved 30,135, r1 57,152, file mtime `Dec 12 00:23`). On the next
> `bb index --post`, the measured value should reproduce the probe row; that reproduction is
> **PROJECTED**, and the probe run is the evidence that it will.

---

## 8. WHAT REMAINS IN THE GAP — 10,685 (honest residual)

| class | rows | why not fixed |
|---|---:|---|
| bare member/type refs, no using proof (`StringReader`, `ConfigureAwait`, `Equal`) | ~10,429 | needs the file's using set **and** the assembly reference list, which the store does not model. Not claimable on "the file has a using" — that per-file blanket is the shape kotlin measured wrong. |
| dotted, prefix is a parent of a project namespace | 256 | project genuinely occupies part of the space; ambiguous by the namespace tree. |

The 26,756 member-position rows the r1 pass keeps withdrawn are also a genuine residual: deciding
`x.Trim()` needs receiver typing, which this store does not carry.

---

## 9. WHAT CHANGED IN `src/ast/`

| file | change |
|---|---|
| `csharp-r1-namespace-reachability.ts` | **new** — namespace-to-namespace reachability restore, 2 guards, wired |
| `csharp-external-declaration.ts` | arm 2 added (fully-qualified inline); arm 1 namespace set now language-scoped |
| `parallel-indexer.ts` | 2 lines of wiring immediately after `applyR1ScopingRefusal`, before the dart/swift repairs |

`tsc --noEmit`: **0 errors attributable to C# files** (4 pre-existing errors in another lane's
untracked `r-binding-metadata-passes.ts`).

## 10. LIMITS

One corpus (Newtonsoft.Json, 951 files). No overload resolution, no generics inference, no receiver
static typing. `extends` (210) / `implements` (71) remain UNVERIFIABLE by the existing checker and are
reported undecidable, never clean.

---

# ROUND 2 — THE PROBE BECAME A STORE MEASUREMENT

Store re-posted **twice** with the fix in `dist/` (`--post`, `NODE_OPTIONS=--max-old-space-size=12288`,
`nice -n 15`). Nothing below is a projection.

## The instrument changed and my census was blind to it

Every language line now includes **FILE-LEVEL rows** — source is a file, not a declaration, so
`source_symbol_id IS NULL` and the file is carried in the row id
`<projectId>:rel:file:<path>:<target>:<kind>:<line>`. My previous census used an INNER JOIN through
`source_symbol_id`, which cannot see them at all: 101,831 symbol-source + **6,427 file-level =
108,258**, the fleet's number.

C# file-level rows: **imports 5,038 · exports 1,077 · uses 304 · references 8**.

## Defect found and fixed this round: my own pass was blind to file-level rows

2,048 file-level `using` rows carried `isUsingDirective = 1` and my arm-1 query — an INNER JOIN on
`source_symbol_id` — could not reach them. Fixed by UNIONing a file-level branch that recovers the
path from the row id (offset **10** after `':rel:file:'`, measured, not estimated).

| file-level arm | rows |
|---|---:|
| scanned | 2,227 |
| **declared** | **1,869** |
| refused — prefix is a parent of a project namespace | 358 |
| file-level GAP before → after | **2,077 → 208** |

## MEASURED — the contract, all four components, residual 0

| | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| lead's reported row | 108,258 | 34,439 (32.4%) | 1,929 | 58,936 | 12,954 |
| **MEASURED now** | 108,258 | **41,141 (38.00%)** | **3,990** | **52,234** | **10,893** |
| Δ | 0 | **+6,702** | **+2,061** | −6,702 | **−2,061** |

`resolved + external` = **41.69%** (was 33.6%). Internal coverage **32.4% → 38.00%**.

## MEASURED per-kind

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 35,792 | 6,377 | 0 | 27,144 | 2,271 |
| references | 19,185 | 6,666 | 1,898 | 7,236 | 3,385 |
| uses | 16,208 | 4,725 | 0 | 10,089 | 1,394 |
| contains | 13,791 | 13,791 | 0 | 0 | 0 |
| instantiates | 10,017 | 2,898 | 65 | 4,897 | 2,157 |
| decorates | 5,163 | 2,044 | 119 | 1,620 | 1,380 |
| imports | 5,038 | 2,959 | **1,900** | 0 | **179** |
| overrides | 1,099 | 332 | 0 | 767 | 0 |
| exports | 1,077 | 1,068 | 0 | 9 | 0 |
| extends | 727 | 210 | 7 | 465 | 45 |
| implements | 161 | 71 | 1 | 7 | 82 |

`imports` is the round's clearest win: GAP **2,042 → 179** (−91%).

## Falsification — FOUR arms, against the RE-POSTED store, not a probe

| arm | population | target name on the row's own line | missing |
|---|---:|---:|---:|
| 1 — r1 restore (type position) | 3,888 | **3,888 = 100.00%** | 0 |
| 2 — fully-qualified inline | 192 | **192 = 100.00%** | 0 |
| 3 — `using` directive (symbol source) | 1,892 | **1,892 = 100.00%** | 0 |
| 4 — `using` directive (FILE level) | 1,869 | **1,869 = 100.00%** | 0 |

**Negative control:** 300 file-level rows re-checked with a planted wrong name — **300/300 rejected,
0.00% false pass.** The detector can fail.

## Correctness — 0 new WRONG

`verify_csharp_whole_population.py` on the re-posted store: examined **36,837**, decided **36,256**,
**WRONG 1 (0.003%)**, UNVERIFIABLE 581 (1.58%). The 6,702 newly resolved rows added **zero** wrong
rows. The single WRONG is the known citation off-by-one in `FuzzRegressionTests.cs` (call on 124,
row cites 123).

## Store status — declared honestly

All 11 derived phases printed `✓`, run exit **0**, `PRAGMA quick_check` = **ok**. But
`brain_index_status.status` still reads `partial` and `indexing_errors` still carries the four phase
failures from the **first** (dist-race) run, because `--post` does not rewrite those columns — the
documented stale-string trap. The store CONTENT is the evidence: enrichment 104,767 rows, gravity
42,375, health 1, fts 42,375.

**Additional real limitation found:** the 6,427 file-level rows carry **no `context`** — the
enrichment pass reported `danglingSources: 6427` and cannot enrich a row whose source symbol does not
exist. That is a shared-instrument limitation affecting every language, not a C# one.

## Residual GAP 10,893 — classified

| class | rows | why it stays |
|---|---:|---|
| symbol-source bare member/type refs with no using proof | ~10,429 | needs the assembly reference list the store does not model |
| symbol-source `using` whose prefix is a parent of a project namespace | 179 | project genuinely occupies part of the space |
| file-level `using` whose prefix is a parent of a project namespace | 179 | same, file-level form |
| file-level other (`uses`/`references`) | 29 | no namespace proof available |

The 26,756 member-position rows the r1 pass keeps withdrawn remain a genuine residual: deciding
`x.Trim()` needs receiver typing, which this store does not carry.

## What changed in `src/` this round

| file | change |
|---|---|
| `csharp-external-declaration.ts` | arm 1 UNIONs a FILE-LEVEL branch (recovers path from row id); arm 2 unchanged |
| `dist/` | rebuilt (`npm run build` / `npx tsup`) so the shipped binary actually carries the fix |

`tsc --noEmit`: **0 errors** in C# files.

---

# ROUND 3 — THE 10,893 GAP CLASSIFIED ON THE WHOLE POPULATION

Lock held by `kotlin-reindex` for the whole round (12:10 onward), and `with-index-lock.sh` correctly
REFUSED my re-post. So arm 3 below is **MEASURED ON PROBE**, not on the store. The store still reads
exactly the lead's row: 108,258 / 41,141 / 3,990 / 52,234 / GAP 10,893.

## The whole population, using `gapSql()` (positive predicate)

| form | rows |
|---|---:|
| symbol-source | 10,685 |
| **file-level** | **208** |
| **TOTAL GAP** | **10,893** |

| kind | rows | using-directive? |
|---|---:|---|
| references | 3,206 | no (bare) |
| calls | 2,271 | no (bare) |
| instantiates | 2,157 | no (bare) |
| uses | 1,394 | no (bare) |
| decorates | 1,380 | no (bare) |
| imports | 179 | yes — parent-namespace refusal |
| references | 179 | yes — parent-namespace refusal |
| implements | 82 | no (bare) |
| extends | 45 | no (bare) |

## The decisive measurement for the largest class

| test on the 10,458 bare-name rows | rows |
|---|---:|
| name declared **anywhere** in the project | **0** |
| name declared **nowhere** (provable-external candidates) | **10,458** |

Zero again — the same 0/0/0 shape that settled kotlin, go and java. The resolver had nothing to pick.

## But "declared nowhere" alone is NOT a proof — two refutations found

**(1) Alias refutation.** `using Foo = Newtonsoft.Json.Bar;` makes `Foo` a local name for PROJECT
code while no declaration carries the spelling `Foo`. Enumerated from the corpus: 20 alias names, of
which **12 are bound to project code** (`Action Assert BindingFlags ErrorEventArgs Extensions
JsonConstructor LogService MemberTypes Staff StreamWriter User ValidationEventArgs`). Measured cost of
the guard: **28 rows refused.**

**(2) The stricter oracle.** A claimed name is refuted if corpus source DECLARES it. First pass found
2 apparent hits; both were **false positives in my own oracle regex** — `delegate object X` (object is
the return type) and a prose comment containing "class object". Re-run with comments stripped and the
name read as the token immediately after the keyword: **0 of 553 distinct claimed names are corpus
declarations.**

## The two classes, and why one is fenced off

| class | rows | decision |
|---|---:|---|
| bare TYPE-position, declared nowhere, non-alias | **8,130** | **DECLARED EXTERNAL (arm 3, this round)** |
| bare `calls` — member position | 2,271 | **FENCED OFF** — `x.Trim()` resolves on the receiver's type, which the row does not record |
| alias-refused | 28 | left in GAP |
| parent-namespace refusals (using + file-level + imports) | 358 | left in GAP |
| file-level other | 29 | left in GAP |

`calls` is excluded structurally, not by threshold: the kind is not in `CSHARP_TYPE_POSITION_KINDS`.

## MEASURED ON PROBE — arm 3

| | rows |
|---|---:|
| bare type-position rows scanned | 8,158 |
| **declared** | **8,130** |
| refused — project-bound alias | 28 |
| refused — project declares the name | 0 |

## Falsification — arm 3

| test | result |
|---|---|
| target name ON the row's own line | **8,130 / 8,130 = 100.00%** |
| name is a corpus-declared type (strict oracle, comments stripped) | **0 / 553 distinct names** |

Six rows read by eye, all genuine type-position external uses:
`ReadOnlySpan<byte> bytes` (FuzzTests.cs:77) · `StringWriter? writer = null;` (JsonPosition.cs:133) ·
`StringBuilder sb = new StringBuilder(capacity);` (JsonPosition.cs:132).

## PROJECTED vs MEASURED — kept separate

| | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| **MEASURED** (store today) | 108,258 | 41,141 | 3,990 | 52,234 | 10,893 |
| **PROJECTED** (store + arm 3, probe-measured) | 108,258 | 41,141 | **12,120** | 52,234 | **2,763** |

Internal coverage unchanged at **38.00%** (arm 3 re-labels rows; it resolves none — every statement is
scoped `target_symbol_id IS NULL`). Resolved+external **41.69% → 49.20%**. GAP **−74.6%**.

The projection is a projection: it needs a `--post` that the lock prevented. It is not a store number
and must not be entered in the fleet table as one.

## NOT STARTED, BY INSTRUCTION — the member-position design note

| | |
|---|---:|
| r1-withdrawn member-position rows | 26,756 |
| of the GAP, bare `calls` (member position) | 2,271 |

Deciding either requires the RECEIVER's static type, which `brain_relationship` does not store. That
is an architectural item — receiver typing would have to be captured at parse time or derived from a
type-inference pass — and it is scoped here with counts only. Not attempted.
