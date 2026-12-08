# Is "resolved" TRUE? — C and C# verification

Campaign question: every number in this campaign treats `target_symbol_id IS NOT NULL` as
"resolved", and nothing ever verified the target is the RIGHT symbol. This pass measures that for
the c-family lanes, with the receipt, a falsified checker, and a WRONG column that was pruned of
every false-positive class found.

Harnesses: `script/xl/verify/run-c.mts`, `script/xl/verify/run-csharp.mts`,
`script/xl/verify/falsify-c.mts`, `script/xl/verify/falsify-csharp.mts`.
Run under `npx tsx` (better-sqlite3 is not loadable under bun).

## RECEIPTS

**C** (`.corpus2/redis`, store `.tmp-c-family/bb-redis-fixed`)

| | |
|---|---|
| `brain_relationship` table rows | 139,280 |
| resolved rows, all languages | 121,910 |
| resolved rows whose SOURCE is `c` | **93,358** |
| not attributable (NULL `source_symbol_id`) | **0** |

**C#** (`.corpus2/newtonsoft`, store `.tmp-c-family/bb-ns`)

| | |
|---|---|
| `brain_relationship` table rows | 111,194 |
| resolved rows, all languages | 95,550 |
| csharp rows with a source symbol | 101,831 |
| ...of which RESOLVED | **88,746** |
| NOT attributable (NULL `source_symbol_id`) | **13,085** |

The C# shortfall is stated rather than joined away: 13,085 csharp rows have no source symbol and
cannot be verified at all.

## TABLE — C (93,358 resolved)

| type | resolved | OK | WRONG | UNVER | NOSRC | wrong% |
|---|---|---|---|---|---|---|
| calls | 48,756 | 0 | **190** | 48,566 | 0 | 0.39% |
| uses | 26,706 | 0 | **100** | 26,606 | 0 | 0.37% |
| references | 13,421 | 0 | 0 | 13,421 | 0 | 0.00% |
| contains | 4,403 | 0 | 0 | 4,403 | 0 | 0.00% |
| overrides | 58 | 0 | 0 | 58 | 0 | 0.00% |
| exports | 14 | 0 | 0 | 14 | 0 | 0.00% |
| **TOTAL** | **93,358** | **0** | **290** | **93,068** | **0** | **0.31%** |

Rule hits: R1 (static cross-TU) 284 · R2 (macro outside include closure) 6 · R3 (name absent) 0.

## TABLE — C# (88,746 resolved)

| type | resolved | OK | WRONG | UNVER | NOSRC | wrong% |
|---|---|---|---|---|---|---|
| calls | 33,519 | 0 | **453** | 33,066 | 0 | 1.35% |
| uses | 14,537 | 0 | **83** | 14,454 | 0 | 0.57% |
| contains | 13,791 | 0 | 0 | 13,791 | 0 | 0.00% |
| references | 13,588 | 0 | **70** | 13,518 | 0 | 0.52% |
| instantiates | 7,795 | 0 | **13** | 7,782 | 0 | 0.17% |
| decorates | 3,664 | 0 | **41** | 3,623 | 0 | 1.12% |
| overrides | 1,099 | 0 | 0 | 1,099 | 0 | 0.00% |
| extends | 675 | 0 | **23** | 652 | 0 | 3.41% |
| implements | 78 | 0 | 0 | 78 | 0 | 0.00% |
| **TOTAL** | **88,746** | **0** | **683** | **88,063** | **0** | **0.77%** |

Rule hits: R1 (private outside owner) 681 · R2 (internal cross-assembly) 2 · R3 (name absent) 0.

## C++ — NO DATA, stated as absence

There is **no C++ corpus** on this machine. All 8 `.cpp` files under `.corpus2/redis` sit in
`deps/` (an index skip pattern) and total 13.6 KB; the redis store contains **0** cpp files and
**0** cpp rows. `.corpus` has 4 C++ files. No C++ table is reported because measuring one would
mean measuring a handful of vendored files. This is absence of evidence, not evidence of absence.

## The WRONG populations

### C — all 290 are C's own linkage model

**R1, 284 rows — a `static` symbol in a `.c` file has INTERNAL linkage.** Examples:

- `src/expire.c:421` binds `mstime()` to the `static long long mstime(void)` that
  `src/redis-benchmark.c:199` defines. `mstime` is declared publicly in `src/server.h:3459`;
  the benchmark's `static` copy is invisible to every other TU.
  (Same for `ustime` — 30+ rows across `expire.c`, `evict.c`, `aof.c`, `client_comp.c`.)
- `src/acl.c:3018`, `src/cluster.c:341` etc. bind `shared.ok`'s field read to
  `static void ok(void)` defined in `src/intset.c:369`. All 100 `uses` rows are
  `field_access` rows pointing at this `intset.c` test helper.
- `src/ae.c:67` binds `aeApiCreate` to `ae_epoll.c` — but see the exception below.

**R2, 6 rows — a macro is per translation unit.** `modules/vector-sets/fastjson_test.c:145`
binds `malloc` to the `#define malloc` in `src/zmalloc.c`, which is not in that TU's include
closure.

### C# — all 683 are C#'s own accessibility model

**R1, 681 rows — a `private` member is reachable only from its own type.**

- `Src/Newtonsoft.Json/JsonConvert.cs:889` writes `jsonSerializer.Deserialize(reader, type)` and
  the row bound `Deserialize` to `Fuzzers.Deserialize`, a private method of the test fuzzer in
  `Src/Newtonsoft.Json.FuzzTests/FuzzTests.cs`. `JsonConvert.cs` declares no `Fuzzers`.
  (Same shape for `Serialize` across `DataTableConverter.cs`, `EntityKeyMemberConverter.cs`,
  `DiscriminatedUnionConverter.cs`, `DemoTests.cs`, `ExceptionTests.cs`.)
- `Src/Newtonsoft.Json/JsonConstructorAttribute.cs:34` writes
  `public sealed class JsonConstructorAttribute : Attribute` and the row bound `Attribute` to
  `XAttributeWrapper.Attribute`, a private member of a converter class in another file.
- `Src/Newtonsoft.Json/Converters/DataTableConverter.cs:176` writes
  `column.DataType.IsArray && ...` — a **property read on a type**, bound to
  `XmlNodeConverter.IsArray`, a private method.

**R2, 2 rows — `internal` across an assembly boundary not covered by a friend grant.**
`Src/Newtonsoft.Json.Tests/CustomJsonConverterTests.cs` etc. reach `internal` members of
`Newtonsoft.Json` **in a different assembly**.

## The false-positive classes this pass had to remove

Each was found by checking a sample against SOURCE, not by trusting the rule. A verifier whose
WRONG column contains false positives is worse than none.

| # | false positive | size | fix |
|---|---|---|---|
| 1 | `static inline` in a **header** is compiled into every including TU | 2,438 | header exception is part of R1 |
| 2 | a `.c` that is **textually `#include`d** shares its includer's TU (redis `ae.c:33` includes `ae_epoll.c`) | 15 | R1/R2 use the *effective* TU closure |
| 3 | `shared.ok` is a **struct field read**, not a call | 5 | R3 gained a call-position test |
| 4 | C# **`partial class`** emits ONE symbol, so the other fragment looks like it does not declare the owner (`JsonReader.Async.cs:36`) | 1 of 25 sampled | R1 also tests the source text |
| 5 | **`InternalsVisibleTo("Newtonsoft.Json.Tests")`** (`AssemblyInfo.cs:48`) legitimately grants internal access | **558** | R2 reads the friend grants |

Class 5 is the largest: R2 fell from 560 to 2 once the grant was modelled.

## FALSIFICATION — the checker goes RED on exactly the seeded rows

`falsify-c.mts` / `falsify-csharp.mts` copy the store, re-point known-good rows at targets whose
incorrectness is true by construction, and re-run the same verifier.

**C**: baseline WRONG=290 → seeded 292. SEED 1 (a same-file call re-pointed at `static
bit_count` in another `.c`) caught by R1; SEED 2 (an absent name) caught by R3; SEED 3 control
(a legitimate cross-file `extern` call) **not** called WRONG. 4/4 assertions PASS.

**C#**: baseline WRONG=683 → seeded 685. SEED 1 (re-pointed at a `private` member of another
file) caught by R1; SEED 2 caught by R3. 3/3 assertions PASS.

## What this pass does NOT claim

`OK` is **0 in both tables** and that is the honest result, not a gap: this pass has only
REFUTATION rules, so a row it cannot refute is `UNVERIFIABLE`, never `OK`. An OK column would
require an affirm mode (receiver-type proof), which C's and C#'s stored metadata do not carry.

`contains` (4,403 C + 13,791 C#) is out of scope and counted UNVERIFIABLE: it points at a
DECLARATION nested in the source symbol's span, so the target name need not appear on
`line_number`. Verifying it needs a span test, not a line test.
