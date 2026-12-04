# T5 / RQ-3 — the measurement, and why "878" is not an answer

Measured 2026-12-03 22:35, live store, read-only, quiet window (`procs=0`).
Project `1d3d57103be91b8f9716d70199fe28a3f39245d9` · 7,346 files · 215,525 symbols · 783,725 edges.

---

## The question the owner asked

> "and even those you claim works, do they actually?"

For cross-language the answer is **no**, and this file is the proof rather than the assertion.

## What is stored

```
is_cross_language = 1                      2 of 783,725
bridge_mechanism set                       2
```

Both of the 2 rows are fixtures:

```
[FIXTURE] test/fixtures/polyglot/ts-js/src/checkout.ts
       -> test/fixtures/polyglot/ts-js/src/pricing   calls / import-path
[FIXTURE] test/fixtures/polyglot/ts-js/src/checkout.ts
       -> test/fixtures/polyglot/ts-js/src/pricing   calls / import-path
```

**0 of the marked rows is product source.**

## The trap I nearly walked into

An ancestor query counts **878 edges whose two endpoints are BOTH resolved and name DIFFERENT
known languages**:

```
calls          718
instantiates    89
references      39
uses            31
implements       1
              ----
               878
```

**878 looks like the answer. It is not.** Measured against the evidence a bridge must cite:

```
878 real different-language edges
...source file HAS an import row naming the target file:   0
...carry any bridge_mechanism other than name-resolution: 876 name-resolution only
```

**Zero of the 878 is named by an import row of its source file.** They are edges between symbols
whose *names* coincide across a language boundary — the exact class the campaign already named and
refused (`crossLanguageStorable`, `src/ast/parallel-indexer.ts:4385`: a mechanism must rest on a
record the index actually holds, and `name-resolution` is deliberately withheld).

So marking those 878 would be the defect, not the fix. It would publish 878 hand-offs the index
cannot justify, in the same shape as `confidence` = the literal 0.9 and `context` = 0.00% before
`8bda1014d`. **The correct number is 0, and 0 is honest.**

## Why the real population is 0 — the measured precondition

A cross-language bridge needs include-shaped import rows to walk:

```
brain_import total rows                          33,047
...resolved to a symbol                           9,074
...include-shaped (.h/.hpp/.inc)                      5
C/C++ files in the index                             20   (c 15, cpp 5)
```

**5 include rows across 20 C/C++ files in a 7,346-file corpus.** `include-chain`,
`macro-include-binding` and `macro-expansion` are 0 for a structural reason, not a code defect:
there is nothing to walk. This matches the ledger's own note that on aspnetcore, of 941
cross-language edges only **14** are named by a direct include while **889** are reached by a chain
— the chain is the backbone, and here the precondition for it does not exist.

## What is therefore TRUE, stated as a verdict

| claim | verdict |
|---|---|
| "cross-language works" | **REFUTED** — 0 product hand-offs |
| "18 marked edges are real" | **REFUTED** — all 18 fixtures (earlier finding, `91ca1307b`) |
| "878 real different-language edges exist" | **NOT an evidence claim** — 0 of 878 named by an import row |
| the four bridges are implemented and their fixtures go RED | **TRUE** |
| the product detects real product hand-offs | **FALSE — 0** |

## What a fix actually requires

Not a bridge edit — a resolver precondition. Either:

1. record include-shaped `brain_import` rows for the 20 C/C++ files (needs the C/C++ analyzer to
   emit `#include` as an import row), then `include-chain` can walk them; or
2. state cross-language as **0 and unsupported on this corpus**, and stop counting fixture rows as
   coverage.

Option 2 is the honest default until option 1 exists. **RQ-3 is PARTIAL with a measured 0.** It
must never again be summarised as "18 edges" or "1,191 hand-offs".
