# erlang — seven-criterion DONE audit (independent audit of criteria 5, 6, 7)

Audited 2026-12-15 against the **live** store (re-indexed 04:03:04 ET, ER-D51/ER-D53 landed),
not against a lane report and not against the pre-re-index store the earlier audit rows quoted.

```
store  .tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db
303 files · 7,013 symbols · 38,068 relationships
edges 36,560 = resolved 17,677 + external 2,243 + by_design 7,450 + residual-policy 0 + GAP 9,190
coverage 48.4% RAW (÷36,560)  ·  51.5% net of external (÷34,317, 2,243 set aside)
contract: closes    cross-check: agrees    census CLOSES at GAP 9,190 of 9,190
```

Live witnesses (all re-run for this audit):
`validation/second-lanes/erlang/DENOMINATOR-LIVE.txt`,
`validation/second-lanes/erlang/C2-REASON-CHECK-LIVE.txt`,
`validation/second-lanes/erlang/P1-CENSUS-LIVE.txt`.

> **Superseded numbers, kept visible.** Before the 04:03 ET re-index the store read
> `36,560 = resolved 17,965 + external 198 + by_design 7,481 + residual-policy 0 + GAP 10,916`,
> **49.1% RAW / 49.4% net (÷36,362)**, GAP split `7,601 / 2,189 / 786 / 319 / 21`,
> `bare-name-undeclared` 319, `implements` 82 = 61 claimed + 21 silent. Every one of those figures is
> superseded by the live numbers in this audit and on `docs/analyzers/erlang.md`; the prior audit
> (commit `8c76ad02f`, 02:42) predates both the re-index (04:03) and `d1686b0e1` (04:03:51).

## Criteria — **7 MET · 0 PARTIAL · 0 NOT MET**

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on the store | **MET** | buckets sum to 36,560, both arms agree; `DENOMINATOR-LIVE.txt` (`contract: closes`, `cross-check: agrees`); live db re-read |
| 2 | coverage printed, every excluded row reasoned | **MET** | both ratios on one line: **48.4% RAW (÷36,560) · 51.5% net of external (÷34,317, 2,243 set aside)**. All **2,243** external rows carry an `externalReason` (2,025 `erlang-builtin-type` + 198 `erlang-preprocessor-builtin` + 20 `erlang-otp-behaviour`); all **7,450** `by_design` rows carry a `bindingPolicy` (`refused-r1-bare-leaf-unscoped` 7,449 + `refused-cross-file-contains` 1). `C2-REASON-CHECK-LIVE.txt`: `external 2243 / extWithReason 2243`, `byDesign 7450 / bdWithPolicy 7450`. The 9,190 GAP rows carry no claim **and are counted, not hidden** (that is criterion 3's population). The instrument's `POPULATION-NOT-QUOTABLE` verdict is its GAP>0 gate, not an unreasoned exclusion. |
| 3 | UNEXPLAINED = 0 or every row named | **MET** | `npx tsx validation/second-lanes/erlang/p1-census.ts <db> erlang` exit **0** → `P1-CENSUS-LIVE.txt`: GAP population **9,190** (symbol-scoped 9,189 + file-level 1) **CLOSES**; causes sum **9,190 of 9,190** → **0 unexplained**. The 7,601 remote-call rows are no longer filed under one "external by construction" cause: the census now reads the corpus and splits them **7,579 remote-call-module-absent (82.5%) · 14 remote-call-corpus-declared-resolver-miss (0.2%) · 8 remote-call-corpus-module-lacks-declaration (0.1%)** (sum 7,601, agreeing with p2's 7,579 / 14 / 8). Remaining causes: macro-undeclared-not-predefined 786 (8.6%) · type-reference-undeclared 483 (5.3%) · bare-name-undeclared 299 (3.3%) · record-shape-undeclared 21 (0.2%). Largest bucket re-counted 7,579 = 7,579 (`AGREES`). The **22** rows whose module IS declared in this corpus are named as open defects (14 resolver gaps + 8 analyzer spellings the corpus refutes), not hidden in the 7,579. |
| 4 | wrong-rate ≥500 decided, 3 control arms | **MET** | **STORE-BINDING 8,716 decided · 73 wrong · 0.838%** (`oracle-erlang-store.ts`; ARM 1 plant-target **0 ABSENT** · ARM 2 plant-plant **1,132 decided / 73 not bound** = 15 row-unbound + 58 no-row (25 off-line + 33 absent), 0 wrong target · ARM 3 control-open 7,584/**0** · ARM 4 1 store-wide / 0 calls · WITHDRAWN 5,456 held out). **D12 falsification triad on the live oracle (`falsify-erlang-oracle.ts`, `FALSIFICATION.json`), exit 0 PASS**: baseline reproduces the record; **plant-target** 1,055 OK bound rows repointed at a differently-named declaration → **1,055/1,055 caught as WRONG**, 0 refused, 0 false pass, **7,530 unbound ARM 3 control rows disclosed as not repointable**; **plant-text** 8,585 OK rows' cited source lines blanked → **8,585/8,585 stopped** (0 wrong, 0 unverifiable, 8,585 no longer decided), 0 false pass; **control-open** clean re-read **8,600/8,600** verdicts identical, 0 extra; store + corpus sha256 unchanged. **Baseline moved twice, both recorded (never lost):** (1) lead's withdrawn-denominator fix `4cd82f546` 14,187/0.324% → **8,709 / 46 / 0.528%**; (2) this lane's **strict same-line+signature mapping** → **8,716 / 73 / 0.838%** because the file-wide name fallback manufactured **1 FALSE WRONG** (`r3_hex_api.erl:103`) and **5 FALSE OKs** (`rebar_test_utils.erl:247,249`; `binomial_heap.erl:51,53`; `providers.erl:237`); a store-binding question is answered by the row the store attributes to THIS line (crosswalk: `oracle-erlang-store.crosswalk.json`, `MAPPING-FIX-EVIDENCE.md`). **ARM 1 ABSENT, not wrong (D14)**: no `.hrl` file-identity symbol, 294 rows undecidable; **7,530 unbound ARM 3 rows are only plant-text-testable, not repointable** (analogous to clojure 467 / scala 1,970). **Both oracle populations disclosed**: store oracle **8,716 / 73 / 0.838%** vs store-free corpus oracle (`oracle-erlang.ts`, emission fidelity) **14,365 / 33 / 0.230%** — different populations, never averaged. **Open defects named, not hidden**: 15 row-unbound wrong rows + 58 analyzer row omissions + 22 remote-call rows (14 resolver + 8 analyzer). |
| 5 | no regex added by this lane's fixes | **MET** | **0** regex constructs added in `src/` across all six erlang commits (`7028f8bc4`, `b3b50f510`, `66cd71e8e`, `92e5a46fd`, `e7822ad5d`, `b27e799e7`); the two analyzer commits `92e5a46fd` and `e7822ad5d` add no `new RegExp`/`.test(`/literal regex (only comments and code) |
| 6 | mutant fails when the fix is reverted | **MET** | falsifiers below. ER-D51: commit `92e5a46fd` records "Disabling the stamp -> exit 1; restored -> exit 0" (the fresh-parse falsifier `verify-builtin-types.ts` also exits 1 when the stamp or the `ctx.declaredTypes` guard is removed). ER-D53: the falsifier check `b` was observed **RED** against the pre-fix store (`0 claimed vs 20 known`) and is **GREEN** (20/20) after the re-index; the fresh-parse both-directions control (`gen_server` external / `my_own_beh` undefined) is in the commit record |
| 7 | docs match the code | **MET — after this audit fixed it (2026-12-15)** | `docs/analyzers/erlang.md` was stale against the post-re-index store (headline table, D51/D53 "not landed", GAP class table, coverage ratios, bare-name partition, criterion 4). Corrected this round; see the criterion-7 section and `DENOMINATOR-LIVE.txt` / `P1-CENSUS-LIVE.txt`. |

## Criterion 6 — falsifiers, run against the live store

| lane file | kind | takes store? | exit | observed |
|---|---|---|---|---|
| `verify-store-completeness.ts` | acceptance gate | yes | **0** | PASS: `brain_file 303 vs corpus 303` delta +0 (on disk 261 `.erl` + 8 `.hrl`); quick_check ok; 0 dangling embeddings |
| `p1-census.ts` | verifier | yes | **0** | GAP closes at 9,190 = 9,189 symbol-scoped + 1 file-level; causes sum 9,190; remote-call split 7,601 = 7,579 module-absent + 14 corpus-declared-resolver-miss + 8 corpus-module-lacks-declaration |
| `p2-remote-call-classify.ts` | classifier | yes | **0** | remote-call sums 7,601 of 7,601 (correct-module-absent 7,579 · a-resolver 14 · b-analyzer 8) |
| `p2b-withdrawn-classify.ts` | classifier | yes | **0** | withdrawn rows 7,449 → (a) corpus exports it 5,475 · (c) unresolvable 1,974, sums 7,449 |
| `p3-bare-name-classify.ts` | falsifier | yes | **0** | NOT BIF-dominated, **4/299 = 1.34%**; partition 281 / 10 / 4 / 3 / 1 = 299 |
| `verify-otp-behaviour-claim.ts` | falsifier (ER-D53) | yes | **0** | **GREEN 6/6** after the re-index: `a0`/`a1` PASS, `b` **20 claimed vs 20 known**, `c0`/`c1`/`c2` PASS |
| `probe-er-d54-drop.ts` | probe (ER-D54) | yes (hard-coded) | **1** | **RED, still open** — store drops **2 of 311** symbols (0.64%), 1 explained by the name-artifact filter (`anon_repo_config`), 0 unexplained |
| `verify-preprocessor.ts` | verifier (ER-D54 preprocessor) | no (fresh parse) | **0** | PASS: 120 files; builtin macros 106/106 claimed external; locally `-define`d 188/188 NOT claimed; 0 builtin names locally declared; witnesses (a)/(b) ok |
| `verify-builtin-types.ts` | falsifier (ER-D51) | no (fresh parse) | **0** | GREEN: 120 files, 1,085 builtin-type rows all claimed external; 335 control rows 0 claimed; shadow fixture OK; 0 unreadable |
| `oracle-erlang-store.ts` | oracle (store-binding) | yes | n/a | **8,716 decided · 73 wrong · 0.838%**; ARM1 0 ABSENT · ARM2 1,132 decided (73 not bound: 15 row-unbound + 58 no-row, 0 wrong target; 5,456 WITHDRAWN excluded) · ARM3 7,584/0 (605 no-row excluded) · ARM4 1 · WITHDRAWN 5,456; 8,600 row verdicts (8,585 ok · 15 wrong); `oracle-erlang-store.out.txt`; old baseline kept as `oracle-erlang-store.pre-strict.out.txt` |
| `falsify-erlang-oracle.ts` | falsifier (D12 triad, criterion 4) | yes (1:1 SQLite backup + corpus x2) | **0** | **PASS**: plant-target 1,055/1,055 caught as WRONG (0 refused/0 false pass; 7,530 unbound ARM 3 rows disclosed non-repointable) · plant-text 8,585/8,585 stopped (0 false pass) · control-open 8,600/8,600 identical · originals unchanged; `FALSIFICATION.json` |
| `oracle-erlang.ts` | oracle (store-free) | no | n/a | 14,365 decided · 33 wrong · 0.230%; `oracle-erlang.out.txt` |

The erlang workset has five defects: **D51** (builtin types), **D53** (OTP behaviour), **D54** (dropped
symbols), plus the remote-call and macro/bare-name classes. D51's falsifier was observed RED with the
stamp disabled and GREEN restored (`92e5a46fd`); D53's falsifier check `b` was RED on the pre-fix store
(`0 claimed vs 20 known`) and is GREEN (20/20) on the re-indexed store. D54 is a store-write defect
**outside this lane's scope** and remains open (the store still drops 2 of 311 symbols). The macro
bucket was a proven **null** result (0 of 12 recoverable), not an unfinished fix.

## Criterion 7 — the page was stale, and this is what was fixed

Criterion 7 is the page-vs-store check, and the risk it targets is a page that is honest in one section
and stale in another. **It was**, in both directions: the earlier audit fixed a page that carried no
store-truth block at all, but then the 04:03 ET re-index moved GAP `10,916 → 9,190` and neither the
page nor the audit caught up. `docs/analyzers/erlang.md` still carried the pre-re-index headline
(`17,965 / 198 / 7,481 / 10,916`, `49.1% / 49.4%`, `36,362`), the pre-re-index GAP class table, and
"NOT LANDED IN THE STORE" for ER-D51 and ER-D53 — both of which the store now contradicts (2,025
`erlang-builtin-type` rows and 20 `erlang-otp-behaviour` rows).

Numbers corrected (live store, 2026-12-15):

| number | stale value on page/audit | live value now stated | evidence |
|---|---|---|---|
| edges split | `17,965 + 198 + 7,481 + 0 + 10,916` | **`17,677 + 2,243 + 7,450 + 0 + 9,190`** | `DENOMINATOR-LIVE.txt` |
| coverage | 49.1% RAW / 49.4% net (÷36,362) | **48.4% RAW (÷36,560) / 51.5% net (÷34,317, 2,243 set aside)** | `DENOMINATOR-LIVE.txt` |
| external reasons | 198, unstated | **2,243** all reasoned: 2,025 `erlang-builtin-type` + 198 `erlang-preprocessor-builtin` + 20 `erlang-otp-behaviour` | `C2-REASON-CHECK-LIVE.txt` + store query |
| by_design | 7,481 | **7,450** all with `bindingPolicy` (7,449 `refused-r1-bare-leaf-unscoped` + 1 `refused-cross-file-contains`) | `C2-REASON-CHECK-LIVE.txt` |
| GAP | 10,916 | **9,190** = 9,189 symbol-scoped + 1 file-level, CLOSES | `P1-CENSUS-LIVE.txt` |
| GAP classes | `7,601 / 2,189 / 786 / 319 / 21` | **`7,579 / 14 / 8 / 786 / 483 / 299 / 21`** — remote-call split 7,579 module-absent + 14 corpus-declared-resolver-miss + 8 corpus-module-lacks-declaration (sum 7,601); superseded table labelled as such | `P1-CENSUS-LIVE.txt` |
| D51 | "NOT LANDED — store stale", store like-match 0 | **LANDED: 2,025 `erlang-builtin-type` rows**; `type-reference-undeclared` 2,189 → 483 | store query + `verify-builtin-types.ts` |
| D53 | "NOT LANDED — store stale", `verify-otp-behaviour-claim.ts` exit 1 | **LANDED: 20 `erlang-otp-behaviour` rows**; falsifier exit **0** (PASS 6/6); 82 implements = 20 external + 61 `refused-r1-bare-leaf-unscoped` + 1 silent (`eunit_listener`) | store query + live run |
| `bare-name-undeclared` | 319, BIF 4/319 = 1.25% | **299, BIF 4/299 = 1.34%** (partition 281/10/4/3/1) | `p3-bare-name-classify.ts` live run |
| `refused-r1-bare-leaf-unscoped` | 7,480 (5,467 / 1,741 / 179 / 61 / 25 / 4 / 3) | **7,449** (5,467 / 1,710 / 179 / 61 / 25 / 4 / 3); 7,480 pre-re-index | store query |
| file breakdown | 261 `.erl` + 8 `.hrl` + 34 assets | **258 `.erl` + 8 `.hrl` + 37 assets** in store; 261 `.erl` + 8 `.hrl` on disk, 3 `.erl` gitignored/not indexed | store query + `find` |
| symbols / relationships | 7,013 / 38,068 | unchanged (7,013 / 38,068) | live query |
| criterion 4 | "7 of 7 MET", "Criterion 4 is QUOTABLE" | **MET**: strict-mapping store-binding 8,716/73/0.838%, D12 falsification triad PASS (plant-target 1,055/1,055 · plant-text 8,585/8,585 · control-open 8,600/8,600), ARM1 ABSENT (D14), both oracle populations | `FALSIFICATION.json` + `oracle-erlang-store.out.txt` |
| criterion 4 baseline history | 14,187/0.324% (denominator bug) → 8,709/46/0.528% (withdrawn fix, `4cd82f546`) → **8,716/73/0.838%** (strict same-line mapping) | all three recorded, latest is live | `MAPPING-FIX-EVIDENCE.md`, `oracle-erlang-store.pre-strict.out.txt`, `oracle-erlang-store.crosswalk.json` |

The D51/D53 overclaim **is now the store's own fact** (2,025 and 20 rows): the page states the fresh
parse AND the store landing, and no longer calls the store stale.

## Criterion 4 — the store-binding measurement and the D12 triad (MET)

- **The measurement.** `oracle-erlang-store.ts` reads the live store and the corpus with the source
  oracle's corrected scanner: **DECIDED 8,716 · WRONG 73 · 0.838%**, over the ≥500 floor. The store-free
  corpus oracle `oracle-erlang.ts` (**14,365 / 33 / 0.230%**) is a different population (emission
  fidelity) and is reported beside it, never averaged.
- **Baseline moved twice; the correction trail is kept.**
  1. `14,187 / 0.324%` was the withdrawn-denominator arithmetic error. The lead fixed it (`4cd82f546`):
     `a2++` ran before `scoreCall` classified the site, so 5,478 `refused-r1-bare-leaf-unscoped` sites
     were being counted in DECIDED; subtracting `a2With` printed **8,709 / 46 / 0.528%** (ARM 2 1,110 ·
     ARM 3 7,599 · WITHDRAWN 5,478).
  2. **Strict same-line+signature mapping (this lane).** The old oracle matched a call to a row by line
     **OR by name anywhere in the file**. That is right for emission fidelity and wrong for store
     binding: site by site it manufactured **1 FALSE WRONG** (`r3_hex_api.erl:103` — the store's same-line
     row is unbound; the fallback reached a local `request` row bound at line 95) and **5 FALSE OKs**
     (`rebar_test_utils.erl:247,249`; `binomial_heap.erl:51,53`; `providers.erl:237` — no row at the
     cited line, matched to a same-name row elsewhere), and scored 22 WITHDRAWN sites and 15 ARM 3
     control sites on another line's row. A store-binding question is answered by the row the store
     attributes to **THIS** line with **THIS** module+function; sites with no same-line row for their
     signature are scored **MISSES**, disclosed as **58** = **25** (same-signature row at another line)
     + **33** (no row for the signature in the file at all — analyzer omissions). New baseline:
     **8,716 / 73 / 0.838%** (ARM 2 1,132: 15 row-unbound + 58 no-row, 0 wrong target; ARM 3 7,584/0;
     WITHDRAWN 5,456). Full site-keyed crosswalk: `oracle-erlang-store.crosswalk.json`,
     `MAPPING-FIX-EVIDENCE.md`; old output preserved as `oracle-erlang-store.pre-strict.out.txt`.
- **D12 falsification triad (criterion 4's arm clause).** `falsify-erlang-oracle.ts` works on a 1:1
  SQLite backup of the store and two corpus copies (originals' sha256 checked unchanged after):
  - **plant-target** — repoint 1,055 OK bound rows at a differently-named declaration: **1,055/1,055
    caught as WRONG**, 0 refused, 0 false pass, 0 verdict missing. Only bound OK rows are repointable:
    the **7,530 unbound ARM 3 control OK rows** cannot be touched by a target repoint and are disclosed
    as such (`unboundOkRowsNotRepointable`; analogue of clojure 467 / scala 1,970) — they are covered by
    plant-text, which stops all 8,585 OK rows.
  - **plant-text** — blank the cited source line of each of the 8,585 OK rows: **8,585/8,585 stopped**
    (0 wrong, 0 unverifiable, 8,585 no longer decided), 0 false pass.
  - **control-open** — clean re-read of the copies: **8,600/8,600** row verdicts identical to the
    baseline, 0 extra.
  - Detail: the oracle emits 8,600 row verdicts (8,585 ok · 15 wrong) for 8,658 decided call
    occurrences; 58 occurrences share a row id with another occurrence and 4 lines carry two
    arity-distinct rows. `--verdicts` does not move the printed aggregates (stdout identical with and
    without, checked). **PASS, exit 0.**
- **ARM 1 is ABSENT, not wrong (D14).** 0 decided / 0 bound: the store holds 281 include rows and none
  is bound because no `.hrl` carries a file-identity symbol. Its 294 rows are undecidable and excluded
  from DECIDED. The corpus oracle's ARM 1 (150/0) is a different, emit-side population.
- **Open defects named, not hidden.** 15 row-unbound wrong rows (listed in the oracle's ARM 2 offense
  list and `MAPPING-FIX-EVIDENCE.md`), 58 analyzer no-row omissions, 22 remote-call rows whose module is
  in the corpus (14 resolver gaps + 8 analyzer spellings the corpus refutes — census split
  `remote-call-corpus-declared-resolver-miss` / `remote-call-corpus-module-lacks-declaration`), and
  ER-D54's 2 dropped symbols (store-write, outside this lane's scope).
## Verification

`npx tsc --noEmit` → **exit 0** (audit is docs-only; no `src/` change).

Re-run commands for every live figure in this file:

```
npx tsx validation/second-lanes/instrument/denominator.ts \
  .tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db erlang
npx tsx validation/second-lanes/instrument/c2-reason-check.mts
npx tsx validation/second-lanes/erlang/p1-census.ts \
  .tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db erlang
npx tsx validation/second-lanes/erlang/verify-store-completeness.ts <db> \
  --root <corpus-root>/bb_tests/repositories/rebar3
npx tsx validation/second-lanes/erlang/verify-otp-behaviour-claim.ts <db>
npx tsx validation/second-lanes/erlang/verify-builtin-types.ts
npx tsx validation/second-lanes/erlang/p2-remote-call-classify.ts <db> <corpus-root>/bb_tests/repositories/rebar3
npx tsx validation/second-lanes/erlang/p2b-withdrawn-classify.ts <db> <corpus-root>/bb_tests/repositories/rebar3
npx tsx validation/second-lanes/erlang/p3-bare-name-classify.ts <db>
npx tsx validation/second-lanes/erlang/probe-er-d54-drop.ts <db>
npx tsx validation/second-lanes/erlang/verify-preprocessor.ts <corpus-root>/bb_tests/repositories/rebar3 120
npx tsx validation/second-lanes/erlang/oracle-erlang-store.ts
npx tsx validation/second-lanes/erlang/falsify-erlang-oracle.ts
```
