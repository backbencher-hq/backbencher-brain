# VIZ-011 — paging loses the scope when a filter removes rows (independent sweep, 2026-12-11)

Found by `ask-lead` (owner `bb_visualize`, sweep round) exercising **the three claims the Lead
named**, then widening beyond them. Every number below was produced by a command whose exit code
was read **this turn**, on the corpus named. Machine load was **8.8–10.2 on 8 CPUs** throughout
(`/proc/loadavg` recorded per measurement); **no latency figure is claimed anywhere in this
document** for that reason.

---

## 1 · The three named claims — all three HOLD

### Claim 1 — two arrangements, switchable without regeneration: **VERIFIED**

Both layouts emit and declare themselves:

| requested `layout` | artifact bytes | `data-bb-layout` in artifact |
|---|---|---|
| `regions` | 146,605 | `\"regions\"` (1 occurrence) |
| `force` | 146,601 | `\"force\"` (1 occurrence) |

The switch is real and in-page, not a regeneration: the artifact publishes
`layouts() → [{regions}, {force}]`, `layout()`, and `setLayout(mode)`, which calls
`restartLayout()` after writing the attribute. The studio shell renders those options as
sidebar buttons (`renderLayouts`), so the descriptor's "both arrangements are offered as a
switch in the generated page's sidebar" is true of the emitted document.

### Claim 2 — the declared-bounds triple: **VERIFIED**

Three DISTINCT numbers, consistent with what was delivered, at every maxNodes:

| `maxNodes` | `totalNodesAvailable` | `originalNodes` | `returnedNodes` | `len(data.nodes)` |
|---|---|---|---|---|
| 3 | 36 | 6 | 3 | 3 |
| 10 | 36 | 20 | 10 | 10 |
| 50 | 36 | 36 | 36 | 36 |

`returnedNodes` equals the delivered array length in every case, so a short page cannot read as a
whole set. (At `maxNodes: 3` the triple is fully distinct; the numbers converge only when the page
covers the scope, which is correct rather than a defect.)

### Claim 3 — the artifact renders offline: **VERIFIED**

Scanned the 146,605-byte `regions` artifact for every way a "self-contained" page can reach the
network — all **zero**:

`http://` 0 · `https://` 0 · `@import` 0 · `<script src` 0 · `<link` 0 ·
`fonts.googleapis` 0 · `cdn` 0.

---

## 2 · Beyond the three claims — the gate battery was not green

`bash validation/tools/bb_visualize/run-gates.sh` → **four gates RED** where §2.14 records
"nine gates green":

| gate | state found | cause |
|---|---|---|
| V3 e2e-corpus | **crash** (`parsed.nodes` of undefined) | gate read the pre-envelope flat shape |
| V5 options | **crash** (`base.nodes` of undefined) | same |
| V9 honesty | **crash** (`base.excluded` of undefined) | same |
| V10 browser | `KNOWN-GAP 0/1` | no chromium binary in this sandbox |

The envelope `{summary, data}` landed in `d6bc58a3c`; the owner-fold gate (V8) was given a
`flattenEnvelope` helper and the other three never were — while the ledger says all five
"parsed the pre-envelope JSON shape" and were repaired.

**Repaired (access-path only, no assertion added, removed or relaxed — the same helper V8
already carries):** V3 → **VERIFIED 27/27**; V5 → 107/114 (real assertion failures, below, no
longer a crash); V9 → **VERIFIED 29/29**.

Two V9 expectations were themselves stale against the product's real interface:
`bb index "<file>"` was asserted where the shipped CLI form is `bb index --file "<file>"`
(declared at `src/brain/freshness.ts:473` and already printed correctly by
`docs/tools/bb_visualize.md:183`). Corrected to the real form; V9 went 28/29 → 29/29.

V10 needs a browser binary this sandbox does not have — environment, not the tool.

---

## 3 · VIZ-011 — the defect the sweep found

### The property that is violated

For a fixed scope and filter, a page read as pages of `m` must equal the slice
`[offset, offset+m)` of the same query read as one wide page. That is prefix stability, and it is
what makes `nextOffset` a cursor rather than a guess. The engine's own comment states it as a
premise:

> "the projection is lossless and prefix-stable: the SQL window is `LIMIT maxNodes*2 OFFSET offset`,
> no row in it is dropped, so `graph.nodes` begins at selection row `offset`"

### The measurement

`bun run validation/tools/bb_visualize/work/viz011-filter-paging.mts` → **exit 1**,
`VIZ-011 FILTER PAGING: FAIL (3)`.

bettercap, `scope: module, target: modules, includeTests: false`:

```
totalNodesAvailable = 48,752
scopeMatches        = 49,217
noiseRemoved        =    465
tiling mismatches   = 9/15 sampled offsets
walk followed nextOffset: 12 rows reached, 48,752 declared
```

**The walk reaches 12 of 48,752 declared symbols and stops**, because at offset 12 the answer
returns zero rows and declares:

> `offset 12 holds no drawable symbol, and the fetch had no rows of its own left to offer — this is
> an empty PAGE, not an empty project: 48,752 symbol(s) match`

That sentence is false. The fetch *did* have rows; the **unit** is wrong. `OFFSET` steps over the
pre-noise population (49,217) while `offset`/`nextOffset`/`totalNodesAvailable` are expressed in the
post-noise one (48,752). Each noise-excluded row that falls **inside** the order shifts every
subsequent page by one, and once the gap exceeds the page window the fetch returns nothing and the
walk terminates.

The fixture form (7 files, `vendor/lib.ts` excluded by default) shows the same defect in miniature:
`totalNodesAvailable: 8`, but walking offsets 0/2/4/6/8 yields **9 rows with `handleRequest` repeated
at offsets 2 and 4**. Tables: `work/probe-v5b.mts`.

### Why no existing prover caught it

`paging-integrity.mts` walks corpora where the noise filter removes **nothing** — measured
`scopeMatches === totalNodesAvailable` on every scope it uses (modules 49,217/49,217, packets
451/451, js 80/80). With nothing removed, the SQL window and the declared total count the same
population and the property holds **by construction**. The defect needs `noiseRemoved > 0`, and no
prover ever asked for a filter that removes rows. **This is the VIZ-008 failure class again, one
filter further out**: a full-walk test that only walks the unfiltered set certifies the unfiltered
set.

### Scope of the damage

Every scope/filter combination where the noise filter removes rows from an ordered set:
`includeTests:false`, `excludePatterns`, the default build-suffix rule, and the default
`vendor/`-style segment rule. It is **silent** (a plausible empty page with a confident sentence),
**reach-dependent** (harmless while the gap stays under the page window), and **absent on the
defaults for bettercap** — which is exactly why a default-config sweep and the existing prover both
pass it.

---

## 4 · What is NOT claimed

- **Not fixed by me.** The fix is in `src/intelligence/visualization/visualization-engine.ts`
  (offset must be expressed in the drawable population, or the noise predicate pushed into the SQL
  that `OFFSET` walks). My scope names `src/intelligence/graph/`, not `visualization/`, and the
  Lead asked to be escalated to before touching shared engine files. **Filed for the Lead.**
- **V10 not passed** — no browser binary in this sandbox.
- **V5's remaining 7 failures** are examined in §5 below and are *not* all product defects.
- **No latency claim.** Load 8.8–10.2 throughout.

---

## 5 · V5's remaining failures, triaged individually

See the ledger row; three are the same unit defect as VIZ-011 (they assert against the pre-noise
population), and the rest are the offset arithmetic following from it. They are **not** filed as
separate defects because they are one root cause, and filing them separately would inflate the
count without adding a fact.
