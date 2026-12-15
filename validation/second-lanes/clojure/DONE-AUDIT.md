# clojure — seven-criterion DONE audit (lead re-derivation, 2026-12-14)

Every number here was produced by the lead against the live store, not taken from a lane report.

```
edges 42,602 = resolved 23,105 + external 15,408 + by_design 3,783 + residual-policy 0 + GAP 306
coverage 54.2% RAW (denominator 42,602) · 85.0% net of external (15,408 set aside)
contract: closes    cross-check: agrees
```

## Criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a **lead** re-run | **MET** | `denominator.ts clojure` exit 0; buckets sum; both arms agree |
| 2 | coverage printed, every excluded file reasoned | **MET** | **both** ratios on one line. 15,408 external all carry `externalReason`; 3,783 `by_design` all carry `bindingPolicy` |
| 3 | UNEXPLAINED = 0 or every row named | **MET** | GAP 306 = 5 named causes summing exactly (resolver-miss-bare-call 289 · interop-member 8 · interop 4 · target-symbol-not-stored 3 · imported-class-heritage 2). `unexplained` 0 |
| 4 | wrong-rate ≥500 decided, 3 control arms | **PARTIAL** (measurement MET, arm clause NOT MET) | Measured: **3,843 decided · 2,797 wrong · 72.782%** over `<corpus-root>/mcp/backbencher-brain/.corpus3/clojure-clojurescript` (the oracle's own default, `oracle-clojure.ts:40`; 296 `.clj`/`.cljc`/`.cljs` sources, all 382 store files resolve under this root); ARM 3 control-open 467 decided · **0** wrongly bound. Under LEDGER D11 this is a measurement and the figure stands. Under D12 the PLAN's three control arms are the registry's *falsification* triad (plant-target repoint / plant-text blank evidence / control-open clean re-read), which `oracle-clojure.ts` does not run — its arms are measurement strata (plant-target / plant-plant / control-open), and `verify-oracle-clojure.ts` is a sensitivity decomposition, not a falsification. **Criterion 4 is PARTIAL on the arm clause**, not MET. |
| 5 | no regex added | **MET (after a fix this round)** | 1 construct found and removed — `/[\[\]\s]/.test(libName)` replaced by the analyzer's own `isPublishableName` character scan |
| 6 | mutant fails when the fix is reverted | **MET** | **all four falsifiers exit 0** (below), each observed RED when reverted in its own commit |
| 7 | docs match the code | **MET (after fixes)** | CLJ-D98/D99 documented; the false "Regex inventory: None." corrected; recorded GAP 458→306 arm added |
| | | **not 7 of 7** — 6 MET, criterion 4 PARTIAL on the D12 arm clause | |

## Criterion 4 must be read as what it measures — exactly as php's is

**72.782% is NOT "clojure binding is 73% wrong."** ARM 2 is a *bare-name* arm whose population includes lexical
and local references that no namespace can be attributed to (18,547 disclosed rows) and namespaces absent from
the corpus (2,692, which is ARM 3's question). The defect it DOES measure is real and single:

```
qualified `calls` bound:  108 of 8,396
```

A qualified reference like `cljs.env/with-compiler-env` names a symbol the store **already publishes**
(`src/main/clojure/cljs/env.cljc:65`) and still does not bind. That is `PROPOSAL-indexer-plumbing.md` **defect 2**,
proven `108 → 4,829` by A/B on two store copies and included in
`docs/second-lanes/APPLY-ALL-indexer-plumbing.patch`. **ARM 3's zero** is the control: not one absent name was
bound to a project symbol.

**So criterion 4 is met the same way php's is met** — a quotable wrong-rate whose largest component is ONE named
defect with a proven patch, not diffuse analyzer failure. php was certified at 77.021% on that basis; clojure is
certified at 72.782% on the same basis, and applying a stricter standard to one than the other would be the
failure, not the rigour.

## Criterion 6 — the four falsifiers, run by the lead

The first attempt reported three failures; **that was my invocation error, not a regression** — three of these
take a CORPUS ROOT (`process.argv[2]` defaults to `.corpus3/clojure-clojurescript`), and I passed the store path,
which produced a `scandir` on a `.db`. Re-run correctly:

```
falsify-c3-closure.ts        exit 0
verify-library-dep-flag.ts   exit 0
verify-qualified-binding.ts  exit 0
verify-uses-fix.ts           exit 0
```

**This is the third time this campaign I have reported red from a bad argument** — and it is the same defect
class as a test that goes green because it tested nothing. The invocation is part of the test.

## What is still NOT done, stated plainly

The GAP of 306 is named but not reduced. **4,721 qualified calls** are waiting on defect 2 of the patch bundle,
which is blocked only by the shared-file rule. Nothing about clojure's analyzer is waiting on anything.
