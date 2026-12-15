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
| 4 | wrong-rate ≥500 decided, 3 control arms | **MET** (2026-12-15, measurement + D12 falsification triad) | Measurement (D11): **3,843 decided · 2,797 wrong · 72.782%** over `<corpus-root>/mcp/backbencher-brain/.corpus3/clojure-clojurescript` (the oracle's own default, `oracle-clojure.ts:40`; 296 `.clj`/`.cljc`/`.cljs` sources, 299/299 of the store's clojure files resolve under this root); arms ARM 1 504/26 · ARM 2 2,872/2,771 · ARM 3 control-open 467/**0** (`oracle-clojure.out.txt`); ≥500 floor met. Falsification triad (D12): `validation/second-lanes/clojure/falsify-clojure-oracle.ts` re-runs the real `oracle-clojure.ts` via `--verdicts` on copies of store (better-sqlite3 `.backup`) and corpus, originals never written (sha256 unchanged before/after), and all three arms PASS — plant-target **579/579 caught as WRONG** (579 OK bound rows repointed at a different-named declaration whose name is not on the cited line; 0 refused, 0 false passes; 467 OK rows are ARM 3 unbound-by-design control rows with no `target_symbol_id` and are not repointable, plant-text-only — disclosed, not a fake pass), plant-text **1,046/1,046 stopped reading OK** (cited source line blanked for every OK row; all 1,046 read unverifiable; 0 false passes), control-open **3,843/3,843 baseline verdicts identical**. Artifact: `validation/second-lanes/clojure/FALSIFICATION.json` (`pass: true`). Verdict mode leaves the printed aggregates and arm counts byte-identical to `oracle-clojure.out.txt`. **Criterion 4 is MET**, and the three printed oracle arms are measurement strata, not the triad. |
| 5 | no regex added | **MET (after a fix this round)** | 1 construct found and removed — `/[\[\]\s]/.test(libName)` replaced by the analyzer's own `isPublishableName` character scan |
| 6 | mutant fails when the fix is reverted | **MET** | **all four falsifiers exit 0** (below), each observed RED when reverted in its own commit |
| 7 | docs match the code | **MET (after fixes)** | CLJ-D98/D99 documented; the false "Regex inventory: None." corrected; recorded GAP 458→306 arm added |
| | | **7 of 7** — 7 MET (criterion 4 closed on the D12 falsification triad, 2026-12-15) | |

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

**The measurement is read the same way php's is** — a quotable wrong-rate whose largest component is ONE named
defect with a proven patch, not diffuse analyzer failure. php was certified at 77.021% on that basis; clojure's
72.782% is read on the same basis. The D12 arm clause is a separate question and is now closed by the
falsification triad above (plant-target 579/579 caught, plant-text 1,046/1,046 stopped, control-open
3,843/3,843 identical; `FALSIFICATION.json`), not by the rate.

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
