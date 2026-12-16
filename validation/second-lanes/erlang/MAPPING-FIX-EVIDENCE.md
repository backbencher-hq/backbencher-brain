# erlang oracle — the same-line mapping fix (criterion 4 baseline move)

Two baselines are on record for `validation/second-lanes/erlang/oracle-erlang-store.ts`. Both are real
measurements of the same live store and corpus; the second is the one that stands.

```
store  .tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db
       sha256 3c99197face930179d7ec8f5318503747264dcb5ff6bbc215952f41cd0340038 (303 files, 7,013 symbols, 38,068 relationships)
corpus <corpus-root>/bb_tests/repositories/rebar3
       sha256 a2bc6992145b708d88a5afcef4f3065d15f97d5acf8fa010506760881715416a (261 .erl + 8 .hrl)
```

## The two baselines

| baseline | when | DECIDED | WRONG | wrong-rate | WITHDRAWN | ARM 1 | ARM 2 | ARM 3 | ARM 4 |
|---|---|---|---|---|---|---|---|---|---|
| `59e64a2c5` (file-wide name fallback) | superseded | 8,709 | 46 | 0.528% | 5,478 | 0 ABSENT | 1,110 decided (45 miss + 1 wrong + 1,064 ok) | 7,599 decided / 0 | 1 |
| **strict same-line mapping (committed)** | **now** | **8,716** | **73** | **0.838%** | **5,456** | 0 ABSENT | 1,132 decided (73 not bound: 15 row-unbound + 58 no-row; 0 wrong target) | 7,584 decided / 0 | 1 |

Both are after the lead's withdrawn-denominator fix (`a2++` ran at the call site before `scoreCall`;
subtracting `a2With` moved the original 14,187 / 0.324% to a defensible denominator). The move from
8,709 to 8,716 is **this lane's mapping fix**; the store never changed.

## Why the mapping changed

The first store-binding oracle matched a call site to a row by **line OR by name anywhere in the
file**. That reasoning is right for an emission-fidelity oracle (does the file carry a row with this
spelling?) and wrong for a **store-binding** oracle (what did the store bind *this* call to?). Measured
site by site, the file-wide fallback manufactured:

- **1 FALSE WRONG** — `apps/rebar/src/vendored/r3_hex_api.erl:103` calls `r3_hex_http:request/5`; the
  store's row at 103 is **unbound**. The fallback reached a LOCAL `request` row at line 26 bound to
  line 95 and called the site a wrong target. No row at the site says the store bound it: the site is
  a **miss** (a row exists, no `target_symbol_id`), not a mis-binding.
- **5 FALSE OKS** — `rebar_test_utils.erl:247,249` (`top_level_deps` rows at 222/228/234),
  `binomial_heap.erl:51,53` (`merge` rows at 55/62), `providers.erl:237` (`get_providers_by_namespace`
  row at 239): the cited line has **no row**; the fallback bound each to a same-name row elsewhere and
  scored it a pass. All 5 are now no-row misses.
- **22 WITHDRAWN sites that the old oracle scored on ANOTHER line's row** (`rebar_opts:get` at
  `rebar_dir.erl:282` where the row is at 321; `rlx_util:indent` at `rlx_overlay.erl:74/79/84` where
  the row is at 39; `rebar_test_utils:expand_deps` at several SUITE lines; etc.). Those sites have no
  same-line row, so the new oracle does not score them as withdrawn (they are no-row misses / not in
  the decided set). 1 of the 22 (`r3_hex_tarball.erl:378 r3_safe_erl_term:format_error`) is a
  row-unbound miss today.
- **15 old ARM 3 control sites** that were scored on a same-name row elsewhere because the file had
  the same spelling at another line; with strict same-line matching they have no row at this line and
  leave the discriminating population. They are disclosed as ARM 3 no-row exclusions.

Fixed rule (`scoreCall`): the row for a call site is a **same-line** row whose `target_external` is
`mod:fn/<arity>`/`mod:fn` (remote) or `fn/<arity>`/`fn` (local). Arity is not required to match, but
where a line holds two arities of one `mod:fn` (5 lines) an exact-arity tie-break selects the row; on
all 5 the store's arity and the scanner's agree. A site with **no same-line row for its signature** is
scored a **MISS** and its sub-kind is disclosed:
`(of the 1,132 decided sites, 58 have NO same-line row for their signature and are scored as misses:
25 have a same-signature row at ANOTHER line, 33 have no row for the signature in the file at all —
analyzer omissions, counted, not hidden)`.

ARM 3 is scoped the same way: 7,584 decided / 0 wrong, with 605 other external sites disclosed as
excluded for having no same-line row (63 have a same-signature row at another line, 542 have no row
for the signature in the file). ARM 1 remains ABSENT (0 bound include rows store-wide), and ARM 4
remains 1 self-contradiction (`0` calls).

## Site-keyed crosswalk (old → new)

`oracle-erlang-store.crosswalk.json` holds the machine-readable crosswalk. The site key is
`<file>|<line>|<shape>`. Counts below are **unique site keys**; the oracle prints **emissions**
(a site can emit more than one row verdict, or none).

Old unique sites: ARM 2 **1,098** (1,060 ok · 37 miss · 1 wrong), ARM 3 **7,541**, WITHDRAWN
**5,462**. New unique sites: ARM 2 **1,120** (1,055 ok · 50 noRow · 15 miss), ARM 3 **7,526**,
WITHDRAWN **5,440**.

| transition | sites | |
|---|---|---|
| ARM 2 ok → ok | **1,055** | still bound and verified |
| ARM 2 miss → miss | **13** | row-unbound misses that stay row-unbound |
| ARM 2 miss → noRow | **24** | no same-line row (the old file-wide match had scored them misses) |
| ARM 2 wrong → miss | **1** | `r3_hex_api.erl:103` — the FALSE WRONG |
| ARM 2 ok → noRow | **5** | the 5 FALSE OKs (`rebar_test_utils.erl:247,249`, `binomial_heap.erl:51,53`, `providers.erl:237`) |
| ARM 2 **+22 new keys** (noRow) | **22** | the 22 old-withdrawn sites re-key as ARM 2 noRow in the new run: 21 have no same-line row → noRow, 1 (`r3_hex_tarball.erl:378`) has an unbound same-line row → miss |

The transition counts above are per unique key: 1,098 old ARM 2 keys + 22 new keys = 1,120 new ARM 2
keys; 7,541 − 15 = 7,526 ARM 3 keys; 5,462 − 22 = 5,440 WITHDRAWN keys. The emission-level
reconciliation (an emission is one site outcome print; a site can emit for more than one row) is:

- Old ARM 2: 1,110 = 1,064 ok + 45 miss + 1 wrong. New ARM 2: 1,132 = 1,059 ok + 15 miss + 58 noRow.
- Old ARM 3: 7,599 → New ARM 3: 7,584 (Δ −15: the 15 sites above leave the discriminating set).
- Old WITHDRAWN: 5,478 → New WITHDRAWN: 5,456 (Δ −22: none of the 22 had a same-line row).
- Old DECIDED 8,709 = 1,110 + 7,599; new DECIDED 8,716 = 1,132 + 7,584.

## The 73 misses in the new baseline are real open defects (not hidden)

- **15 row-unbound** (a call row exists at this line for this signature and has no `target_symbol_id`):
  `rebar_fetch.erl:22 rebar_resource_v2:lock`, `:91 needs_update`,
  `rebar_hex_repos.erl:72 rebar_hex_repos:anon_repo_config`,
  `rebar_pkg_resource.erl:299 rebar_hex_repos:anon_repo_config`,
  `rebar_prv_clean.erl:95 rebar_compiler:clean`, `rebar_prv_completion.erl:69 rebar_completion:generate`,
  `rebar_prv_state.erl:37 rebar_state:to_list`, `r3_hex_api.erl:103 r3_hex_http:request`,
  `r3_hex_repo.erl:314 request`, `:318 request_to_file`,
  `r3_hex_tarball.erl:378 r3_safe_erl_term:format_error`, `:628 tokens`, `:650 tokens`,
  `:733 token`, `:762 token`.
- **58 no-row sites** (the analyzer emitted no call row for the occurrence at this line):
  25 have a same-signature row **at another line** (`rebar_dir.erl:282 rebar_opts:get` etc.),
  33 have no row for the signature in the file at all (list-comprehension / expression call sites).
- The oracle output prints the 15 named + the 25 line-attribution names (offense list, `ARM_SHOW`);
  the 33 omit their own shape list but are counted and disclosed.

## Verification

- `npx tsx validation/second-lanes/erlang/oracle-erlang-store.ts` → exit 0, stdout identical with and
  without `--verdicts`; emitted baseline: **DECIDED 8,716 · WRONG 73 · 0.838% · WITHDRAWN 5,456**.
- Site-keyed crosswalk regenerated from the two runs (`oracle-erlang-store.crosswalk.json`).
- The D12 falsification triad was re-run on the strict baseline and passes (see
  `falsify-erlang-oracle.ts`, `FALSIFICATION.json`): baseline matches record; plant-target 1,055/1,055
  caught as WRONG, 0 refused, 0 false pass, 7,530 unbound ARM 3 rows disclosed non-repointable;
  plant-text 8,585/8,585 OK verdicts stopped, 0 false pass; control-open 8,600/8,600 identical;
  originals unchanged.
- `npx tsc --noEmit` exits 0.
