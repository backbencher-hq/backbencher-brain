# bb tools — ground-zero research

**Status:** IN PROGRESS — this file is the living record. Do not read it as finished.
**Author:** Lead (slot 0). **Purpose:** establish, from measurement, which of the 16 tools earn their place,
which overlap, what each one uniquely knows, and what the set is missing — before any planning.

> RULE FOR THIS DOCUMENT: every claim carries either a command + output, or is marked
> **UNVERIFIED**. A statement about a tool that was read from its descriptor but not run is
> labelled *claimed*, not *measured*. The whole reason this campaign is being restarted is that
> "the rows closed" got confused with "the answers are good".

---

## 0. Why this document exists

The owner's standard: tools must be *good enough to win*, not honest about being weak. A prior pass
closed 15 of 16 tools on contract rows while only 3 had a measured answer-quality number. The set
also duplicates itself: measured `bb_graph` and `bb_analyze` both return **238** callers for
`dispose`, and `bb_analyze` carries four modes (`callers`, `callees`, `trace`, `impact`) that
restate `bb_graph`/`bb_impact`.

The product's claimed advantage is **the index**: we can say not just "who calls X" but *how the
edge was bound and how much to trust it*. Competitors cannot. That advantage must be the axis on
which every tool is judged.

---

## 1. Method

TBD — filled as research proceeds.

---

## 2. Inventory (measured 2026-12-09)

Generated from the live registry (`PUBLIC_TOOL_DESCRIPTORS`), not from prose.

| tool | mutation | modes | params |
|---|---|---|---|
| `bb_search` | read | 4 | 13 |
| `bb_ask` | read | 1 | 2 |
| `bb_health` | read | 2 | 12 |
| `bb_patterns` | read | 2 | 9 |
| `bb_security` | read | 1 | 4 |
| `bb_visualize` | read | 5 | 13 |
| `bb_migrate` | read | 1 | 6 |
| `bb_analyze` | read | **11** | 7 |
| `bb_doc` | read | 7 | 11 |
| `bb_edit` | write | 6 | 15 |
| `bb_index` | write | 4 | 2 |
| `bb_graph` | read | 1 | 9 |
| `bb_impact` | read | 1 | 4 |
| `bb_cross_language` | read | 1 | 2 |
| `bb_annotate` | write | 1 | 4 |
| `bb_annotations` | read | 1 | 4 |

**First reading:** `bb_analyze` carries 11 modes while `bb_graph`/`bb_impact` carry 1 each with
richer parameters (9 and 4). That inversion is suspicious on its face — the narrow tools are the
parameterised ones.

## 2b. Latency (measured 2026-12-09, SampleApp, warm, `npx tsx` = includes ~2s startup)

| tool | call | wall |
|---|---|---|
| `bb_graph` | `dispose` callers depth 3 | **5,340 ms** |
| `bb_impact` | `dispose` | **5,471 ms** |
| `bb_analyze` | `mode:stats` | **7,524 ms** |
| `bb_search` | `dispose` limit 5 | **9,081 ms** |
| `bb_health` | default | **18,445 ms** |
| `bb_patterns` | limit 5 | **36,133 ms** |

**This is a product defect, not a footnote.** The charter's own budget is 2,000 ms for
`bb_health` and 5,000 ms for the large tier. Measured: **`bb_health` is 9x over its own stated
budget, `bb_patterns` 7x over.** A tool that takes 36 s is not competitive with grep at any
quality level.

> NOTE: these are cold-ish `npx tsx` runs and include TS transpile startup. A fair measurement must
> separate startup from work. **This row is flagged UNVERIFIED-FOR-FAIRNESS until the CLI is
> measured from `dist/` with startup subtracted.** Recording it now so the bias is not lost.

## 3. Overlap matrix (measured)

TBD

---

## 4. Tool-by-tool findings

### 4.1 `bb_search` — CORRECTED: 11/12 top-1 (92%). My first measurement was WRONG.

> **SELF-CORRECTION, recorded rather than deleted.** My first probe reported 5/8 (63%) and I wrote
> that "3 failures are wrong-language contamination". **That was my error, not the tool's.** I had
> hand-written the expected file for each query instead of reading it from the index. Two of the
> three "misses" were names that exist in ONE place, and the tool returned that place correctly:
> · `ThemeColors` is `interface` in `website/src/lib/theme/types.ts` — the tool returned exactly that;
>   my guess (`lib/theme/theme_colors.dart`) contains different classes entirely.
> · `UploadService` is one copy at `lib/services/upload/upload_service.dart`; the tool's first three
>   were its CALLERS, which is not a wrong answer to a name query but is also not the definition —
>   open question, see below.
> · `StripeService` genuinely has **6 copies** across Dart and JS, so "the correct file" is not
>   single-valued and the query was unscoreable as I framed it.

**Corrected method:** ground truth is now taken FROM THE INDEX
(`brain_symbol JOIN brain_file`), and only symbols with **exactly one copy** are scored, so
"correct file" is unambiguous. Probe: `validation/tools-future/q3.mts`.

| result | value |
|---|---|
| top-1 | **11/12 = 92%** |
| top-3 | **11/12 = 92%** |

The single miss is `TrafficTier` — an `enum_member` inside `ad_discovery_state.dart`; the tool
returned two files that *reference* it rather than the file that *declares* it.

**Verdict on `bb_search`:** it is genuinely good on unambiguous symbol queries. The real open
question is narrower and worth keeping: **for any name, should the DEFINITION outrank the
REFERENCES?** Today it often does not, and an agent asking "where is X defined" can receive
call sites. That is a ranking question with a clear bar, not a broken tool.

**What this taught me about the whole audit:** every ground-truth claim must be read from the index,
never written from memory. The same mistake would have produced false findings on five other tools.

### 4.4 `bb_graph` reports a FAMILY total that reads as a SYMBOL total — REAL DEFECT

Measured: `bb_graph {"symbol":"validate","direction":"callers","maxDepth":3}` answers
**`totalCallers: 708`**.

Ground truth from the index:

| copy of `validate` | stored `calls` rows |
|---|---|
| `lib/bloc/ads/ad_purchase_cubit.dart` | **40** |
| `website/package.json` | 0 |

So the database holds **40** callers for the method, and the answer says **708**.

The tool is not lying — it declares `nameMatches: 2`, `crossCopy: true`, and names the copy it
picked. But **the headline number a reader takes away is 708, and the true answer for the symbol
it answered about is 40.** An agent reading `totalCallers: 708` will conclude this method is
load-bearing; it has 40 callers.

**Why this matters more than any contract row:** this is the number an agent uses to decide
"is it safe to touch this?" It is off by 17x, and the correction is buried in a sub-object rather
than being the headline. The same measure on `getString` gave **1000** — a suspicious round number
that needs the same investigation.

**Open question:** is `totalCallers` intended to mean "callers of this NAME across all copies"?
If so it is a different metric from "callers of the symbol you picked", and the answer must not
present it as the latter. That is a naming/semantics decision for the design phase, not a quick fix.

### 4.2 `bb_graph` vs `bb_analyze` — MEASURED DUPLICATION

Same question, default parameters, same corpus:

| tool | call | answer |
|---|---|---|
| `bb_graph` | `{"symbol":"dispose","direction":"callers"}` | **238** |
| `bb_analyze` | `{"mode":"callers","target":"dispose"}` | **238** |

Identical. `bb_analyze` carries four modes that restate other tools outright:
`callers`, `callees`, `trace` → `bb_graph`; `impact` → `bb_impact`.

### 4.3 `bb_graph` vs `bb_impact` — NOT duplicates, but the descriptor does not say why

| tool | `dispose` | semantics (measured) |
|---|---|---|
| `bb_graph` | **238**, `truncated:true`, `maxDepthReached:4` | transitive caller WALK to depth 5 |
| `bb_impact` | **56**, `truncated:false` | DIRECT dependents, flat, budgeted |

Different questions, different numbers, both correct. This pair is legitimate. The defect is that
nothing in either descriptor tells an agent **which one answers "what breaks if I change this"** —
and the intuitive answer (impact) is the one that under-counts by 4x if the change ripples.

### 4.4 `bb_graph` reports 708 callers where the index holds 40 — REAL DEFECT (found this session)

The hub probe (`q4.mts`) surfaced a number that looked implausible, so it was checked against the
database:

```
index truth:  SELECT COUNT(*) FROM relationship WHERE target='…:ad_purchase_cubit.dart:validate:515'
              → 40
bb_graph:     {"symbol":"validate","direction":"callers","maxDepth":3}
              → totalCallers: 708,  nameMatches: 2,  crossCopy: true,
                 picked: lib/bloc/ads/ad_purchase_cubit.dart
```

**708 is the TRANSITIVE walk from 40 direct callers** — that part is legitimate. The defect is what
the number is labelled. `totalCallers: 708` reads as "708 things call `validate`". The truth is
"40 things call this method, and 668 more call those, transitively".

At `maxDepth:1` the tool reports **36** callers (the 40 minus noise filtering), and at depth 3 it
reports **708**. So `totalCallers` changes meaning with `maxDepth` while keeping one name, and the
only hint is `maxDepthReached: 4` buried in the summary.

**Why this matters to the owner's standard:** an agent reasoning about blast radius reads 708 and
concludes "this is a hub, do not touch it". The database says 40. This is precisely the
"true statement about the query, misleading statement about the code" failure the campaign exists
to remove — and it survives in a tool that was marked closed.

**Fix direction (not yet implemented):** `totalCallers` must name its own depth semantics, e.g.
`directCallers: 40` + `transitiveCallers: 708` as separate fields, or rename to `reachableAtDepth`.
A single number that silently changes meaning with a parameter is the defect.


### 4.4 `bb_graph` on ambiguous names — the number answers a question the agent did not ask

Measured on `validate`, which has **2 copies** in the index:

| field | value |
|---|---|
| `totalCallers` | **708** |
| `nameMatches` | 2 |
| `crossCopy` | true |
| `picked` | `lib/bloc/ads/ad_purchase_cubit.dart` |

Ground truth from the index — callers per copy:

```
lib/bloc/ads/ad_purchase_cubit.dart   40 direct callers
website/package.json                    0
```

So the picked copy has **40** direct callers, and the answer reports **708**.

**This is a real defect and it is the most important one found so far.** The tool declares
`nameMatches: 2` and `crossCopy: true`, so it is *disclosed* — but the headline number an agent
reads first (`totalCallers: 708`) is not the number of anything. It is a transitive walk across a
copy FAMILY. An agent asking "how risky is touching `validate`" reads 708 and concludes enormous
blast radius; the truth is 40.

**This is exactly the owner's complaint** — "their data is worse than the grep and lies of them" —
except here the index data is fine and the *presentation* misleads. `bb_graph` holds the right
facts and leads with the wrong number.

'''
PY
echo done


### 4.5 `bb_patterns` — returns ZERO product code on a real app; 81% is tooling noise

Measured, `limit:100`, `scope:all`, SampleApp:

| category | files in the returned page |
|---|---|
| `lib/` (the actual Flutter app) | **0** |
| `_dev/` + `.copilot-tools/` (scratch scripts, evidence dumps) | **26 of 32** |
| total paths parsed | 32 |

The census header claims **5,727 findings** (another run said 7,891). Not one of the first 32
surfaced paths is application code. The top findings are `high-complexity-function` in
`_dev/m17b_design_audit.mjs` and `_dev/m95_*_probe.js` — probe scripts written to *test* the app.

**This is the owner's exact complaint: "others are full with the noise."** A dead-code / anti-pattern
tool that never mentions your product code has no value no matter how correct its filtering is.

There is a noise policy in the engine (`AnalysisExclusions.isHardNoisePath`) — it filtered
`vendor/`, `node_modules/` etc. in the graph tools. It is clearly **not** excluding `_dev/` and
`.copilot-tools/`, which on THIS corpus are ~80% of the files. Whether that is a missing default or
a corpus-specific problem is a design question; either way the default ranks noise first.

**Verdict:** `bb_patterns` is not "working but noisy" — on a real repo it is **useless by default**.
It needs a project-scoped noise configuration and a product-code-first ranking before it earns a
place.

