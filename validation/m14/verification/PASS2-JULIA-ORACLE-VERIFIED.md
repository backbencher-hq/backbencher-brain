# julia pass 2 — the 4 "MISSING" rows were the ORACLE's defects, not the analyzer's, and the Lead verified each one

The julia lane pushed back on my defect report and **was right on every point.** Each claim checked at the
source by me, not accepted on report.

## 1. `from: ""` is BY DESIGN — my "empty source" reading was a misread

I reported `calls -> missing` as *"a row with no source is not an edge."* **Wrong.**
`differential.ts:12227` builds truth rows as `{ label, from: "", target }`, and the comparator is
**label|target** (`:15493`, `:28423`, `:31649`), so an empty `from` is the normal shape for a truth row and not
a missing field. **I read a display default as a data defect.**

## 2. All four MISSING rows are the TRUTH side fabricating — verified individually

| row | what the oracle did | verdict |
| --- | --- | --- |
| `calls -> missing` | `@test_throws "…Missing are not callable" missing(1)` — the source **asserts it is not callable** | **oracle FP.** `missing` is in `IMPLICIT_OR_CONSTANT` (`real-julia-analyzer.ts:187`: `"nothing", "missing", "undef", "ARGS", "ENV", …`), so the analyzer correctly refuses it |
| `contains $(gensym()) -> MyAbstractParent` | `@eval module $(gensym())` — a module name that is an **interpolation** | **oracle FP.** Raw child text read as a name |
| `uses -> :\n6` / `:\n30` | an **IR-snapshot dump**, not Julia source; `pathText` = `n.text.trim()` with no identifier test | **oracle FP.** Confirmed at `script/m14/oracles/julia-imports.ts:97-99` |

**So julia's analyzer emitted none of the four garbage rows.** My defect report said these were analyzer
defects; they are oracle defects. **The analyzer was correct and my reading of the tool's output was not** —
which is the sixth wrong-query error of the campaign and, again, mine.

## 3. The rate is measured, and it found ONE bug carrying almost all of it

80-file arm (`files=80`, 14,689 rows):

```
TOTAL       14,689 rows   91 badTarget  1 badSource   0.626%
imports        129 rows   30 bad       23.256%   <- THE OUTLIER, and it is ONE spelling
extends        177         0            0.565%
references   2,208        28            1.268%
calls        6,979        24            0.344%
contains     1,606         4            0.249%
uses         3,227         5            0.155%
instantiates   340         0            0.000%
```

**Every one of the 30 `imports` bad targets is the same spelling:** `using .Core: …` makes the oracle publish
`".Core"` while the analyzer publishes `"Core"` — `moduleOfEntry` → `pathText` never strips the leading dot
(**verified at `julia-imports.ts:97-99`**, which is `.trim()` and nothing else). **One `stripPrefix(".")` fixes 23.3% → ~0**, and it is the single highest-value oracle fix in this lane.

## 4. Two things the lane refused to paper over, which is why this is trustworthy

- *"The `imports` fix is **my** correction to a bug I found in the oracle, so it needs the fixture-first
  discipline before it counts."* **Correct** — an oracle fix is still a fix and still needs a fixture that
  fails without it, or it is an unverified claim about a verifier.
- *"The 300-file rate arm needs a machine with wall-clock room to actually run."* The 300-file arm was
  **OOM-killed at 1.8 GB free with 10+ agents on the box**, so **0.626% is a rate on 80 files, not on the
  corpus**, and the lane said so rather than quoting it as the corpus rate.

## What this changes in the wave record

**`PASS2-DIFFERENTIAL-DEFECTS-FOUND.md` DEFECT 2 is WITHDRAWN as an analyzer defect and reclassified as four
oracle false positives plus one real oracle spelling bug.** The other three defects stand:

- **solidity DEFECT 1 — REAL and already fixed in flight:** MISSING **15 → 3** after the receiver fix
  (`self.tail.extract()` now emits `uses -> tail`), with a fixture that also pins the negative control.
- **vue DEFECT 3 — unresolved**, both directions of `imports`.
- **svelte DEFECT 4 — unresolved**, and it still questions pass 1's lowercase rule.

**The lesson, and it is the campaign's recurring one:** *MISSING is a statement about the TRUTH side's output,
not about the analyzer.* A differential row proves **the oracle derived it**, never that the analyzer should
have. **Every MISSING row must be adjudicated against the source before it is called a defect** — the julia lane
did that and I had not.
