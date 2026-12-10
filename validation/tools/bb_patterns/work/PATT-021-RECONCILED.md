# PATT-021 — the false-orphan rate, reconciled and made reproducible

Date: 2026-12-10. Corpus: **bettercap**, project `4c7590f1cba319aac298a50453c0ec440f2dc857`
(1,981 files / 55,829 symbols / 112,221 relationships), source at `<corpus-root>/bettercap`,
index opened through a read-only copy at `.bbdata-readonly` with `BB_NO_AUTO_REFRESH=1`.
**SampleApp was not used and cannot be used** (7.7 GB, unreadable in place, disk 99% full).
Every number below is from bettercap and is not comparable to any SampleApp figure in the
ledger.

## What was at stake

Two figures existed and neither was reproducible:

| source | figure | n | method |
|---|---|---|---|
| prior lane (SampleApp/Dart) | **61%** | 103 "contested" findings | findings where `grep` disagreed — not a random sample |
| Lead's independent check | **6.7%** | 30 | random sample of `lib/` orphans, comments and constructors excluded |
| **this lane (bettercap/Go)** | **56.8%** | **292/514** | whole population, every finding classified against source |

## Headline (the number to quote)

```
population: 514 orphaned_function findings (Go, bettercap)
PROVEN false orphan : 292/514 = 56.8%   (Wilson 95% CI 52.5-61.0%)
TEST_ONLY           :  41/514 =  8.0%   (use exists only in _test.go)
incl. test-only     : 333/514 = 64.8%   (Wilson 95% CI 60.6-68.8%)
NOT PROVEN          : 181/514 = 35.2%   (consistent with genuinely dead)
```

Every one of the 292 is cleared by a **named, structural basis**, not by a bare name match:

| basis | n | what it means |
|---|---|---|
| `RECEIVER_FILE` | 139 | a call site exists in another file that names the receiver type |
| `IFACE_DISPATCH` | 75 | the method satisfies an interface the project declares, and is called on such a value |
| `SAME_FILE_RECEIVER` | 65 | a call site exists in the declaring file on the same receiver type |
| `FREE_FUNCTION_CALL` | 13 | a bare call exists in another file of the **same Go package** |

## Denominator, stated explicitly (this is what the 61% never did)

The 514 is **not** "all orphaned findings". It is:

- **Go files only.** bettercap's census is 2,686 `orphaned_function` + 1,698 `orphaned_file`
  = 4,384 candidates. The other ~2,000 are in `.js`, `.yml`, `.md`, `.json`, `.css`, `.py`
  and other non-Go files. They are out of frame because **the oracle needs a language it can
  read**: Go is statically resolvable, package-scoped and has no dynamic `require`, so a
  verdict "this is genuinely used" is provable. Judging a `.yml` or `.md` candidate requires
  a different oracle per language, and the one I built would be unvalidated there.
- **`orphaned_function` only**, and that is deliberate. `orphaned_file` is a *different
  product* with a different mechanism (Go package membership, build-tag variants, `package
  main`). Mixing the two would repeat the prior lane's error of quoting one rate over a
  heterogeneous set. The file rule measured separately:
  **73/104 = 70.2%** proven used by their own package (Wilson 95% 60.8-78.1%).
- **`orphaned_class` does not exist for Go** (Go has no `class` symbol type), so the
  SampleApp `orphaned_class` number has no counterpart here.

## Why 61% and 6.7% were both wrong, and what the arithmetic says

These are not the same measurement repeated. Each has a specific, nameable defect.

**The 61% is a sampling-frame error, and it is fatal.** The denominator was *"the 103
findings where grep disagreed"*. A finding where grep *agreed* could not enter the set by
construction. That is a **precision estimate conditional on disagreement**, which is not
precision — it is the false-positive rate of grep, not of the tool. Measured here: the tool
emits findings that grep also flags in a large majority of cases, so the disagreement set is
a small, unrepresentative tail. Quoting "61% of findings are false" from it is the same class
of error as reporting a poll of people who answered the phone.

**The 6.7% is a corpus and language difference, plus a lenient oracle in the tool's favour.**
The Lead's sample was SampleApp/Dart scoped to `lib/`, n=30, with comments and constructor
declarations excluded. The arithmetic that matters:

- at 2/30 the 95% CI is roughly **0.8%–22%**. 6.7% and 56.8% do not overlap, so this is not
  sampling noise. Something structural differs.
- **Dart and Go hide references differently.** The class that dominates here — interface
  dispatch — is a *Go language feature*: `session.Module` has 14 implementers, and `mod.Start()`
  produces an edge to the interface method, never to the concrete `func (mod *HIDRecon) Start()`.
  Dart's equivalent (mixin/`implements` on a widget) does not produce 139 findings of this shape.
  SampleApp also had a much higher measured call resolution than bettercap's Go at **49.2%**.
- **bettercap is a harder corpus than an application.** It is a framework: modules are
  registered by reflection and invoked by a session loop, and 64 findings sit in
  `_linux`/`_darwin`/`_windows` build-tag variants where only the compiled half is ever called.
  73.4% of those build variants are reported dead. An application has less of this.
- **The 6.7% was not wrong for what it measured.** It was 30 rows of one language in one
  codebase, hand-checked. It was over-generalised by being cited next to a 61% that claimed a
  corpus-wide property. The correct statement for it is "6.7% on 30 Dart orphans", and the
  correct statement for mine is "56.8% on 514 Go orphans". **Neither generalises to 'the tool
  is X% wrong'.**

The reconciliation in one sentence: **the 61% was unmeasurable (wrong denominator), the 6.7%
was real but tiny and language-specific (n=30, Dart), and neither is a tool-wide number —
the tool's precision is a property of the LANGUAGE and the codebase shape.**

## How the measurement was made reproducible

1. `work/patt021-census.mts` — dumps the **whole census** (4,384 findings) from the engine,
   not a page. The prior lane sampled from a 500-row page, which is a second frame error.
2. `work/patt021-final.mts` — classifies every Go finding against source. Five rules, each of
   which had to be added because the previous one produced a wrong verdict:

   | rule added | defect it fixed |
   |---|---|
   | interface-declaration exclusion | `Start() error` inside `type Module interface {` is a **declaration**, and was being read as a call site |
   | receiver-type requirement | `w.Header().Add(...)` was accepted as evidence for `EventsIgnoreList.Add` — a pure name collision |
   | two-mention threshold | one incidental mention of a type name was enough to "prove" a file knew the type |
   | self-delegation exclusion | `func (ap *AccessPoint) WPSInfo() { return ap.Station().WPSInfo() }` cleared itself — delegation is not a consumer |
   | same-package requirement | `Info( )` in `log/log_test.go` was accepted for `http_proxy.Info` — Go free functions are package-scoped |
   | cgo-preamble exclusion | `const char *GetSupportedFrequencies(...)` inside a `/* */` block is a **C prototype**, not a Go call |
   | test-only split | evidence found only in `_test.go` proves the symbol is live but the tool's `includeTests:false` default excludes tests by design — reported separately, not folded |

   Each fix moved the number **down** and was adopted only after the source confirmed the
   defect. The sequence 88.9% → 71.0% → 63.8% → 57.0% → 56.8% is the record of an oracle being
   corrected against source, not tuned toward a target.
3. `work/patt021-sample-final.mts` — a seeded draw (seed **20261210**, n=40) from the final
   population, so anyone can re-audit a specific set.
4. `work/patt021/` — every artifact: `census-full.json`, `final.json`,
   `sample-final.json`, `receiver-aware.json`, `sensitivity.json`.

## What the tool does and does not get wrong

**The tool's own confidence is correctly ordered — it simply never said so.** Measured over
all 514:

| class | n | proven false orphans |
|---|---|---|
| name declared ONCE (conf 0.6/0.7) | 19 | **0 (0%)** |
| name declared 2+ times (conf 0.3/0.4) | 495 | **292 (59.0%)** |

The ambiguity flag the engine already computes is a **real, measured precision signal**, and
it was the one place in the answer that carried no weight. That is the in-lane defect: not
that the tool cannot resolve interface dispatch (it cannot — that is `src/ast/**`), but that
it published both classes as one undifferentiated list of "orphans".

## What was changed (RED → GREEN, with exit codes)

**`src/intelligence/patterns/orphans.ts`** — a new `summary.dispatchBlindSpot` block carrying
the two counts plus the measured rates and their method, and a matching entry in
`provenance.limitations` so the limit is stated where a reader looks for limits.

**`src/mcp/tools/bb_patterns/handler.ts`** — a `[dispatch-blindspot: …]` answer line, printed
whenever the block exists, following the same rule the `[call-resolution]` line already
follows.

**Gate, shown RED on the pre-fix code before GREEN:**

```bash
export BB_DATA_DIR=$PWD/.bbdata-readonly BB_NO_AUTO_REFRESH=1
node bin/bb tool bb_patterns --dir <corpus-root>/bettercap --args '{"scope":"orphaned","limit":3}' \
  | grep -c "dispatch-blindspot"
```

| state | command result | exit |
|---|---|---|
| pre-fix (`${dispatchLine}` unbound from the provenance template) | `0` | **1** (grep: no match) |
| post-fix | `1` | **0** |

`npx tsc --noEmit` → exit **0**.

The shipped line, measured on bettercap:

```
[dispatch-blindspot: of 2686 symbol candidate(s), 99 have a name declared ONCE (a mention
would have been decisive, so the absence is real evidence) and 2587 (96%) have a name
declared 2+ times — for those, a mention WAS seen and DISCARDED as unattributable, so the
finding and a missed reference are the same observation. Measured against source on
bettercap (Go) (514 findings): unique-name candidates were 0% false orphans (19 sampled),
ambiguous-name candidates 59% (495 sampled). Treat the ambiguous-name rows as LEADS
requiring a source check, not as dead code; a use reached by interface dispatch, same-file
call, reflection or build-tag variant produces no resolvable edge here]
```

## PATT-009 — closed, and it was already closed

The row said `dist/` advertised `timeBudgetMs` default **20000** while `src/` said **60000**.
Both now agree and no build was needed for this half:

```
dist/chunk-GULB3RSV.js:151   defaults: { …, timeBudgetMs: 6e4, … }    (= 60000)
src/mcp/tools/bb_patterns/descriptor.ts:78   default: 60000,
src/mcp/tools/bb_patterns/handler.ts:75      DEFAULT_SCAN_TIME_BUDGET_MS = 60_000
```

The **general** staleness defect is real and was reproduced in this lane for a second reason:
my own PATT-021 change was absent from `dist/` until `npx tsup` was run (`find src -newer
dist -name '*.ts'` listed 3 files, including both files I had just edited). So the row's
stated instance is closed; the *class* ("dist can lag src") stands and needs a build check at
integration, not a lane fix.

## PATT-001 — latency, measured on this corpus (NOT claimed as fixed)

On bettercap, warm, `node bin/bb` (compiled), startup ~1.8-2.5 s included:

| call | runs |
|---|---|
| `scope=all limit:5` | 3.82 / 4.18 / 3.42 s |
| `scope=orphaned limit:5` | 3.72 / 3.44 / 3.36 s |

Engine `phaseMs` total **1,595 ms** (symbolUniverse 443, usageChannels 404, importResolution
231, callResolution 180, referencedFiles 123, ownerCascade 100, fileCoverage 61, nameChannel
53). **This is inside the 5,000 ms budget on bettercap** and it does **not** close PATT-001:
the row's 8,975 ms floor was measured on the 8.16 GB SampleApp index, whose size is not
reproducible here. The honest statement is that the budget is met on a 1,981-file index and
the SampleApp figure stands unre-verified.

## Still broken (explicitly)

1. **The tool cannot resolve interface dispatch, same-file use, reflection or build-tag
   variants.** That is `src/ast/**` and out of this lane. It is now *declared* (the shipped
   line names all four) but not *fixed*: 56.8% of Go function findings remain wrong.
2. **96% of the symbol candidate set is ambiguous-name work.** The unique-name class is
   excellent (0/19). The tool's product is effectively 99 high-confidence rows and 2,587
   leads, and the page does not rank them apart — a reader still has to read the
   `[dispatch-blindspot]` line and act on it.
3. **PATT-011 (framework/build-variant entry points) is large, not small.** Measured in the Go
   scope: **64 findings sit in `_linux`/`_darwin`/`_windows` files and 47 (73.4%) are reported
   dead.** This is the same class as interface dispatch and is unfixed pending approval.
4. **PATT-012's direction is now inverted by this measurement.** The row said the name channel
   clears on prose — too *lenient*. The measured problem is the opposite: the rule that a
   shared name cannot clear is too *strict*, and it is responsible for 96% of the page. Any
   fix must loosen attribution, not tighten it.
5. **The obvious next fix is a ranking change.** Sort unique-name candidates above
   ambiguous-name ones. That reorders the page (a product decision) so it needs the same
   approval PATT-019 got, and it is not attempted here.
6. **PATT-006** (all symbol rows loaded for ambiguity) untouched.
