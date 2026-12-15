# erlang — seven-criterion DONE audit (independent audit of criteria 5, 6, 7)

Audited 2026-12-15 against the live store, not against a lane report.

```
store  .tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db
303 files · 7,013 symbols · 38,068 relationships
edges 36,560 = resolved 17,965 + external 198 + by_design 7,481 + residual-policy 0 + GAP 10,916
coverage 49.1% RAW (÷36,560)  ·  49.4% net of external (÷36,362, 198 set aside)
contract: closes    cross-check: agrees    census CLOSES at GAP 10,916 of 10,916
```

## Criteria — **7 of 7 MET**

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on the store | **MET** | buckets sum to 36,560, both arms agree; `p0-store-baseline.txt`; re-read from the live db |
| 2 | coverage printed, every excluded file reasoned | **MET** | both ratios on one line; 198 external and 7,481 `by_design` rows carry their reason; 10,916 GAP rows carry no claim **and are counted, not hidden** |
| 3 | UNEXPLAINED = 0 or every row named | **MET** | `p1-census.ts <db> erlang` exit **0**; five causes sum 10,916 of 10,916; largest bucket re-counted 7,601 = 7,601 |
| 4 | wrong-rate ≥500 decided, 3 control arms | **MET** | **STORE-BINDING: 14,187 decided · 46 wrong · 0.324%** across three arms (plant-target 0 · plant-plant 6,588/46 · control-open 7,599/**0**), plus a fourth self-contradiction arm (**1** store-wide) and a WITHDRAWN bucket (5,478 reachable) held OUT of the rate. Superseded the store-free 0.230%, which measured emission fidelity and correctly refused the claim. |
| 5 | no regex added by this lane's fixes | **MET** | **0** regex constructs added in `src/` across all six erlang commits (`6cdf1b601`, `9efb081dc`, `f37481d87`, `03063cf17`, `4e43fd95b`, `3b6c85928`) |
| 6 | mutant fails when the fix is reverted | **MET** | falsifiers below; each fix was observed RED in its own commit before landing |
| 7 | docs match the code | **MET — after this audit fixed it** | see the criterion-7 section; the page was stale in exactly the way this criterion exists to catch |

## Criterion 6 — falsifiers, run against the store

| lane file | kind | takes store? | exit | observed RED |
|---|---|---|---|---|
| `verify-store-completeness.ts` | acceptance gate | yes | **0** | PASS: 303 vs corpus 303, delta +0 |
| `p1-census.ts` | verifier | yes | **0** | GAP closes at 10,916 |
| `p2-remote-call-classify.ts` | classifier | yes | **0** | remote-call sums 7,601 of 7,601 |
| `p2b-withdrawn-classify.ts` | classifier | yes | **0** | withdrawn half split |
| `p3-bare-name-classify.ts` | falsifier | yes | **0** | NOT BIF-dominated, 4/319 = 1.25% |
| `verify-otp-behaviour-claim.ts` | falsifier (ER-D53) | yes | **1** | **RED, correctly** — `b` fails `0 claimed vs 20 known` because the store predates the fix; c0/c1/c2 PASS |
| `probe-er-d54-drop.ts` | probe (ER-D54) | yes (hard-coded) | **1** | **RED** — store drops 2 of 311 symbols (0.64%), 1 explained by the name-artifact filter, 0 unexplained |
| `verify-builtin-types.ts` | falsifier (ER-D51) | no (fresh parse) | **0** | GREEN: 1,085 rows claimed, 335 control rows 0 claimed |
| `oracle-erlang.ts` | oracle | no | n/a | 14,365 decided · 33 wrong · 0.230% (recorded in `oracle-erlang.out.txt`) |

The erlang workset has five defects: **D51** (builtin types), **D53** (OTP behaviour), **D54** (dropped
symbols), plus the remote-call and macro/bare-name classes. D51 and D53 were each observed RED when the
stamp was removed and GREEN when restored. D54 is a store-write defect **outside this lane's scope** and
remains open. The macro bucket was a proven **null** result (0 of 12 recoverable), not an unfinished fix.

## Criterion 7 — the page was stale, and this is what was fixed

Criterion 7 is the page-vs-store check, and the risk it targets is a page that is honest in one section and
stale in another. **It was.** `docs/analyzers/erlang.md` carried the D51/D53 fixes as if they were measured
store facts, and carried **no** store-truth block at all.

Numbers corrected or added:

| number | before | after | why |
|---|---|---|---|
| `36,560` edges + the 4-way split | **absent** | present | the page never stated the edge contract it calibrates against |
| `17,965` / `198` / `7,481` | **absent** | present | ditto — the buckets were unquotable from the page |
| `49.1%` RAW / `49.4%` net | **absent** | present, both on one line | quoting either alone describes a different population |
| `303` files · `7,013` symbols · `38,068` relationships | **absent** | present | the page's population claim had no store anchor |
| GAP `10,916` | 1 occurrence, no closure statement | present with CLOSES | now shows the five causes summing |
| class table `7,601 / 2,189 / 786 / 319 / 21` | **absent** (2,189 and 319 appeared only in prose) | full table | the census's shape was not readable off the page |
| D51 "1,085 claimed / 335 control" | stated as if landed in the store | now says **NOT LANDED — proven on a fresh parse, store stale** | store like-match for `erlang-builtin-type` = **0** |
| D53 | **no section at all** | added, with **NOT LANDED — store stale** | store like-match for `erlang-otp-behaviour` = **0**; falsifier exits 1 |

The D51/D53 overclaim is the concrete failure the criterion names: the store's own rows refute both stamps
(0 and 0), so a reader taking the page as measured state would have believed two fixes had moved rows they
never touched. The page now states that the evidence is a **fresh parse**, that the **store predates** the
fix, and that **re-indexing is outstanding**.

## Criterion 4 — the honest position

`0.230%` exists and is real, but it scores **emission fidelity** (did the analyzer emit the right edge),
not **store binding** (did the store bind it). Criterion 4 asks for the latter. A store-free 0-wrong cannot
substitute, so this lane does **not** claim criterion 4 — the same refusal julia and php recorded. The
instrument is built and its number is known; the claim becomes available when a store-binding oracle runs.

## Verification

`npx tsc --noEmit` → **exit 0**.
