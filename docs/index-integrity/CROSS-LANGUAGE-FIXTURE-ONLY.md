# THE FIXTURE-ONLY FINDING — measured 2026-12-03 21:22, day 4

**This file exists because the owner asked the right question: "even those you claim works, do they
actually?" The answer for cross-language is NO. What follows is the command and its output.**

---

## The claim that was published

Six commits reported cross-language as landed, with a closed vocabulary of eight bridge
mechanisms and "21/21 fixtures RED". The live store marks **18** of 783,725 edges
`is_cross_language=1`:

```
import-path                2
subprocess                12
http-contract              2
generated-code             1
ffi                        1
include-chain              0
macro-include-binding      0
macro-expansion             0
```

That table was read as "five mechanisms work". **It does not say that. Here is what it says.**

---

## The measurement that settles it

Every one of the 18 marked rows, joined to both endpoint files:

```
$ python3 -c "SELECT r.bridge_mechanism, sf.language, tf.language, sf.relative_path ..."

import-path      typescript->javascript  test/fixtures/polyglot/ts-js/src/checkou...
import-path      typescript->javascript  test/fixtures/polyglot/ts-js/src/checkou...
generated-code   python->protobuf        validation/cross-language-fixtures/bridg...
subprocess       typescript->bash        script/m14/completion-gate.ts
subprocess       typescript->bash        script/m14/erlang-extended-census.ts
subprocess       typescript->bash        script/m14/javascript-arm.ts
subprocess       typescript->bash        script/m14/javascript-arm.ts
subprocess       typescript->bash        script/m14/javascript-overrides-scope.ts
subprocess       typescript->bash        script/m14/php-population.ts
subprocess       javascript->typescript  script/m14/refresh-incoming-lane.cjs
subprocess       python->typescript      script/m14/python-implements-mutants.py
subprocess       python->typescript      script/m14/python-implements-mutants.py
subprocess       typescript->javascript  script/m25/run-vscode-e2e.mts
subprocess       markdown->typescript    validation/m14/proposals/clean-residual-...
subprocess       typescript->python      validation/cross-language-fixtures/bridg...
ffi              csharp->c              validation/cross-language-fixtures/bridg...
http-contract    python->csharp          validation/cross-language-fixtures/bridg...
http-contract    python->csharp          validation/cross-language-fixtures/bridg...
```

```
$ ... classify each row by whether either endpoint is a fixture/validation/script/test path

marked rows touching fixture/validation/script paths:  18 of 18
marked rows in REAL product source:                     0 of 18
```

**18 of 18 are fixtures. 0 are product source.**

The languages are genuinely different (18/18 `DIFF`, 0 `SAME`, 0 `UNKNOWN`) — so the *label* is
not lying about the pair. **The population is lying about the product.** Every hand-off the
detector reports is between two files that exist to test the detector.

---

## The two mechanisms that were counted as "working" are also not

`subprocess` was the largest at 12 and was read as the strongest evidence. Measured:

```
subprocess edges whose target is a SCRIPT:        10
subprocess edges to a real product file:           1
```

**10 of 12 point at files under `script/m14/`** — the verification scripts themselves. The
detector's evidence is that a script invokes another script. That is the detector observing its own
test harness and calling it a product hand-off.

---

## Why `include-chain` can never fire here — the root cause

Not a bug in the bridge. The bridge is written and its fixtures go RED. **The evidence it needs is
not in the index:**

```
brain_import rows whose spec is a .h/.hpp/.inc include:   5
C/C++ files in the index:                                20   (c 15, cpp 5)
```

A transitive include chain needs include-shaped import rows to walk. There are **5**, across **20**
C/C++ files in a 7,346-file corpus. `include-chain` is not failing to fire — **there is nothing for
it to fire on.** `macro-include-binding` and `macro-expansion` have the same condition and the same
zero.

**And the ledger's own note on why this matters:** on the aspnetcore corpus, of 941 cross-language
edges only **14** are named by a direct include while **889** are reached by a chain. The chain is
the backbone the product is sold on, and on THIS corpus the precondition for it does not exist.

---

## What this means for RQ-3

RQ-3 was recorded as **PARTIAL — "18 of ~1,191 real hand-offs marked"**. That was already the honest
weak point. It is worse than PARTIAL: **the 18 are not real hand-offs, so the true marked population
of real product hand-offs is 0, not 18.** The ~1,191 figure has its own unreconciled variants
(1,182 / 1,186 / 1,187 / 1,191 — see CAMPAIGN-STATE T4) and must not be quoted as a denominator
until it is settled.

**Corrected statement, for the ledger:**

> RQ-3: cross-language marks **0 real product hand-offs**. 18 rows are marked; all 18 are between
> fixture/validation/script files. `subprocess` (12) is 10 script-to-script self-references.
> `include-chain`, `macro-include-binding`, `macro-expansion` are 0 for a measured structural
> reason: 5 include-shaped import rows across 20 C/C++ files. The bridges are implemented and their
> fixtures are RED-capable; **the product population is empty.**

---

## The general defect this exposes — the campaign's own named class, at the top level

The campaign's named defect class is **"one field being read as the answer to two questions."**

Here the field is `bridge_mechanism` COUNT. It answers *"did the detector ever fire"*. It was read
as the answer to *"does the product detect real hand-offs"*. Those are different questions, and the
gap between them is the entire distance between a green gate and a working feature.

**A fixture that goes RED proves the detector CAN see. It never proves the detector DOES see the
product.** Those need separate numbers, and only the second one is the product.

---

## THE SAME QUESTION ASKED OF `confidence` — and it is the same answer

The question was "even those you claim works, do they actually?" I asked it of the one field the
campaign reported as the HEALTHY 100%:

```
$ distinct confidence values on all 783,725 edges
    0.9   472506
    1.0   207303
    0.8    34575
    0.85   32945
    0.95   29459
    0.6     6522
```

That looks like a spread. It is not. Restricted to the `calls` kind — the kind with the most
independent evidence:

```
calls edges:                 463,461
at exactly confidence=0.9:   459,735  =  99.20%
```

**99.20% of `calls` edges carry the identical value, and that value is a constant literal in the
source.**

**FIRST SUSPECT, DISPROVED.** I named `src/lsp/type_inference_surface.ts:128`
`ENGINE_CONFIDENCE_FLOOR = 0.9` as the writer. It is not:

```
calls@0.9 whose bridge_mechanism IS NULL:  459,735   <- the ordinary resolver's rows
calls@0.9 whose bridge_mechanism is SET :        0   <- zero bridge rows at 0.9
```

`ENGINE_CONFIDENCE_FLOOR` is a **floor applied when ANSWERING** (`type_inference_surface.ts:663`
rejects answers below it). It never writes the column. **Second guess, verified:** the writer is a
hard-coded literal at `src/ast/real-typescript-analyzer.ts:5628`, inside the `uses`-edge push:

```ts
              confidence: 0.9,
              metadata: { declaredTypeRole: role },
```

**The value is the literal that was typed, not a measurement that was taken.**

So "confidence populated on 100% of edges" answers *"is the column non-NULL"*. It was read as
*"has each edge's confidence been measured"*. **Those are different questions.** The field is
populated and hollow — the same shape as `context` (populated nowhere) and `bridge_mechanism`
(populated only by fixtures), one level more convincing because the number looks like data.

**`confidence` is a floor assigned to almost every edge, not a measurement of almost every edge.**
A field that reports the constant it was initialised to is the definition of asserting a
measurement never taken.
