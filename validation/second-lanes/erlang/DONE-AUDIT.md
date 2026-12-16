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
> (commit `0f7bfc84e`, 02:42) predates both the re-index (04:03) and `ed6aef18f` (04:03:51).

## Criteria — **6 MET · 1 PARTIAL · 0 NOT MET**

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on the store | **MET** | buckets sum to 36,560, both arms agree; `DENOMINATOR-LIVE.txt` (`contract: closes`, `cross-check: agrees`); live db re-read |
| 2 | coverage printed, every excluded row reasoned | **MET** | both ratios on one line: **48.4% RAW (÷36,560) · 51.5% net of external (÷34,317, 2,243 set aside)**. All **2,243** external rows carry an `externalReason` (2,025 `erlang-builtin-type` + 198 `erlang-preprocessor-builtin` + 20 `erlang-otp-behaviour`); all **7,450** `by_design` rows carry a `bindingPolicy` (`refused-r1-bare-leaf-unscoped` 7,449 + `refused-cross-file-contains` 1). `C2-REASON-CHECK-LIVE.txt`: `external 2243 / extWithReason 2243`, `byDesign 7450 / bdWithPolicy 7450`. The 9,190 GAP rows carry no claim **and are counted, not hidden** (that is criterion 3's population). The instrument's `POPULATION-NOT-QUOTABLE` verdict is its GAP>0 gate, not an unreasoned exclusion. |
| 3 | UNEXPLAINED = 0 or every row named | **MET** | `npx tsx validation/second-lanes/erlang/p1-census.ts <db> erlang` exit **0** → `P1-CENSUS-LIVE.txt`: GAP population **9,190** (symbol-scoped 9,189 + file-level 1) **CLOSES**; causes sum **9,190 of 9,190** → **0 unexplained**: remote-call-module-qualified 7,601 (82.7%) · macro-undeclared-not-predefined 786 (8.6%) · type-reference-undeclared 483 (5.3%) · bare-name-undeclared 299 (3.3%) · record-shape-undeclared 21 (0.2%). Largest bucket re-counted 7,601 = 7,601 (`AGREES`). |
| 4 | wrong-rate ≥500 decided, 3 control arms | **PARTIAL on the D12 arm clause** | **MEASUREMENT (LEDGER D11): STORE-BINDING 8,709 decided · 46 wrong · 0.528%** (`oracle-erlang-store.ts`, arms plant-target **0 ABSENT** · plant-plant 1,110/46 · control-open 7,599/**0**, plus ARM 4 self-contradiction 1 store-wide and WITHDRAWN 5,478 reachable held out). **Corrected 2026-12-15**: the oracle's contract already says a WITHDRAWN row is excluded from both numerator and denominator, but `a2++` ran at the call site BEFORE scoreCall classified it, so the earlier printed DECIDED counted 5,478 refused r1 sites (14,187 / 0.324% was that arithmetic error; the oracle now subtracts `a2With` and prints 8,709 / 0.528%, with the ARM 2 line showing `1,110 decided · 5,478 WITHDRAWN excluded`). **PARTIAL, not MET, on the arm clause (LEDGER D12/D21):** the PLAN's three arms are the registry **falsification triad** (plant-target / plant-text / control-open), `plant-text` blanks the row's cited evidence line and must stop it reading OK; erlang's oracle still runs only measurement strata (plant-target / plant-plant / control-open), not that falsification triad, so no erlang oracle is falsified yet and the "three control arms" claim is withdrawn. **ARM 1 is ABSENT, not wrong (LEDGER D14):** 0 decided / 0 bound because no `.hrl` carries a file-identity symbol (the oracle prints ABSENT); its 294 rows are undecidable and excluded from DECIDED. **Both oracle populations disclosed:** store oracle **8,709 / 46 / 0.528%** (was 14,187 / 0.324% before the withdrawn-denominator fix) vs store-free corpus oracle (`oracle-erlang.ts`, emission fidelity) **14,365 / 33 / 0.230%** (ARM1 150/0 · ARM2 6,607/33 · ARM3 7,608/0) — different populations. |
| 5 | no regex added by this lane's fixes | **MET** | **0** regex constructs added in `src/` across all six erlang commits (`6cdf1b601`, `9efb081dc`, `f37481d87`, `03063cf17`, `4e43fd95b`, `3b6c85928`); the two analyzer commits `03063cf17` and `4e43fd95b` add no `new RegExp`/`.test(`/literal regex (only comments and code) |
| 6 | mutant fails when the fix is reverted | **MET** | falsifiers below. ER-D51: commit `03063cf17` records "Disabling the stamp -> exit 1; restored -> exit 0" (the fresh-parse falsifier `verify-builtin-types.ts` also exits 1 when the stamp or the `ctx.declaredTypes` guard is removed). ER-D53: the falsifier check `b` was observed **RED** against the pre-fix store (`0 claimed vs 20 known`) and is **GREEN** (20/20) after the re-index; the fresh-parse both-directions control (`gen_server` external / `my_own_beh` undefined) is in the commit record |
| 7 | docs match the code | **MET — after this audit fixed it (2026-12-15)** | `docs/analyzers/erlang.md` was stale against the post-re-index store (headline table, D51/D53 "not landed", GAP class table, coverage ratios, bare-name partition, criterion 4). Corrected this round; see the criterion-7 section and `DENOMINATOR-LIVE.txt` / `P1-CENSUS-LIVE.txt`. |

## Criterion 6 — falsifiers, run against the live store

| lane file | kind | takes store? | exit | observed |
|---|---|---|---|---|
| `verify-store-completeness.ts` | acceptance gate | yes | **0** | PASS: `brain_file 303 vs corpus 303` delta +0 (on disk 261 `.erl` + 8 `.hrl`); quick_check ok; 0 dangling embeddings |
| `p1-census.ts` | verifier | yes | **0** | GAP closes at 9,190 = 9,189 symbol-scoped + 1 file-level; causes sum 9,190 |
| `p2-remote-call-classify.ts` | classifier | yes | **0** | remote-call sums 7,601 of 7,601 (correct-module-absent 7,579 · a-resolver 14 · b-analyzer 8) |
| `p2b-withdrawn-classify.ts` | classifier | yes | **0** | withdrawn rows 7,449 → (a) corpus exports it 5,475 · (c) unresolvable 1,974, sums 7,449 |
| `p3-bare-name-classify.ts` | falsifier | yes | **0** | NOT BIF-dominated, **4/299 = 1.34%**; partition 281 / 10 / 4 / 3 / 1 = 299 |
| `verify-otp-behaviour-claim.ts` | falsifier (ER-D53) | yes | **0** | **GREEN 6/6** after the re-index: `a0`/`a1` PASS, `b` **20 claimed vs 20 known**, `c0`/`c1`/`c2` PASS |
| `probe-er-d54-drop.ts` | probe (ER-D54) | yes (hard-coded) | **1** | **RED, still open** — store drops **2 of 311** symbols (0.64%), 1 explained by the name-artifact filter (`anon_repo_config`), 0 unexplained |
| `verify-builtin-types.ts` | falsifier (ER-D51) | no (fresh parse) | **0** | GREEN: 120 files, 1,085 builtin-type rows all claimed external; 335 control rows 0 claimed; shadow fixture OK; 0 unreadable |
| `oracle-erlang-store.ts` | oracle (store-binding) | yes | n/a | **8,709 decided · 46 wrong · 0.528%**; ARM1 0 ABSENT · ARM2 1,110/46 (5,478 WITHDRAWN excluded) · ARM3 7,599/0 · ARM4 1 · WITHDRAWN 5,478; `oracle-erlang-store.out.txt` |
| `oracle-erlang.ts` | oracle (store-free) | no | n/a | 14,365 decided · 33 wrong · 0.230%; `oracle-erlang.out.txt` |

The erlang workset has five defects: **D51** (builtin types), **D53** (OTP behaviour), **D54** (dropped
symbols), plus the remote-call and macro/bare-name classes. D51's falsifier was observed RED with the
stamp disabled and GREEN restored (`03063cf17`); D53's falsifier check `b` was RED on the pre-fix store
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
| GAP classes | `7,601 / 2,189 / 786 / 319 / 21` | **`7,601 / 786 / 483 / 299 / 21`** (superseded table labelled as such) | `P1-CENSUS-LIVE.txt` |
| D51 | "NOT LANDED — store stale", store like-match 0 | **LANDED: 2,025 `erlang-builtin-type` rows**; `type-reference-undeclared` 2,189 → 483 | store query + `verify-builtin-types.ts` |
| D53 | "NOT LANDED — store stale", `verify-otp-behaviour-claim.ts` exit 1 | **LANDED: 20 `erlang-otp-behaviour` rows**; falsifier exit **0** (PASS 6/6); 82 implements = 20 external + 61 `refused-r1-bare-leaf-unscoped` + 1 silent (`eunit_listener`) | store query + live run |
| `bare-name-undeclared` | 319, BIF 4/319 = 1.25% | **299, BIF 4/299 = 1.34%** (partition 281/10/4/3/1) | `p3-bare-name-classify.ts` live run |
| `refused-r1-bare-leaf-unscoped` | 7,480 (5,467 / 1,741 / 179 / 61 / 25 / 4 / 3) | **7,449** (5,467 / 1,710 / 179 / 61 / 25 / 4 / 3); 7,480 pre-re-index | store query |
| file breakdown | 261 `.erl` + 8 `.hrl` + 34 assets | **258 `.erl` + 8 `.hrl` + 37 assets** in store; 261 `.erl` + 8 `.hrl` on disk, 3 `.erl` gitignored/not indexed | store query + `find` |
| symbols / relationships | 7,013 / 38,068 | unchanged (7,013 / 38,068) | live query |
| criterion 4 | "7 of 7 MET", "Criterion 4 is QUOTABLE" | **PARTIAL on the D12 arm clause**: 8,709/46/0.528% measurement, ARM1 ABSENT (D14), both oracle populations, no falsification triad | LEDGER D11–D14 |

The D51/D53 overclaim **is now the store's own fact** (2,025 and 20 rows): the page states the fresh
parse AND the store landing, and no longer calls the store stale.

## Criterion 4 — the honest position (LEDGER D11–D14)

- **The measurement (D11).** `0.230%` from `oracle-erlang.ts` is **emission fidelity** (14,365 decided
  / 33 wrong), not store binding. The store-binding oracle `oracle-erlang-store.ts` reads the live
  store and reuses the corpus oracle's corrected scanner: **DECIDED 8,709 · WRONG 46 · 0.528%**, over
  the ≥500 floor. That number is a real measurement and stands. (It was 14,187 / 0.324% until the
  withdrawn-denominator defect was fixed on 2026-12-15: 5,478 `refused-r1-bare-leaf-unscoped` sites
  were being counted in the denominator even though the oracle's own header says a WITHDRAWN row is
  excluded from both numerator and denominator.)
- **The arm clause (D12).** Criterion 4 requires the PLAN's three control arms, which are the
  registry **falsification triad** (plant-target / plant-text / control-open; `plant-text` blanks the
  evidence line and must stop the row reading OK). The erlang oracles print **measurement strata**
  (ARM 1 plant-target, ARM 2 plant-plant, ARM 3 control-open) — not the triad — and no oracle under
  `validation/second-lanes/` has been falsified. Criterion 4 is therefore **PARTIAL**, not MET on the
  arm clause; the audit withdraws the "MET across three arms" claim while keeping the measurement.
- **ARM 1 (D14).** ARM 1 plant-target is **0 decided / ABSENT**, not wrong: no `.hrl` carries a
  file-identity symbol, so an include cannot bind in this store's symbol space. The corpus oracle's
  ARM 1 is 150/0 on a different (emit-side) population. The two populations are disclosed side by
  side, never averaged.
- **What would lift it:** a falsification run (repoint an OK row; blank its evidence line; re-read a
  clean baseline) on the erlang oracle, or an owner ruling that the strata reading satisfies the
  criterion.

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
```
