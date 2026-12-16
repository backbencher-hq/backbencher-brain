# ELIXIR — CERTIFICATION RECONCILIATION (measured 2026-12-15, read-only)

Store under audit: `.tmp-en4b/elixir/projects/4c0cdc63a51841eb8cf46a245690a52ff12c2d78/brain.db`
(19,857,408 B; no `.index.lock`; WAL 0; `PRAGMA quick_check` = ok; 84 files, all indexed;
`codebase_git` = `https://github.com/elixir-lang/plug.git|f6cb9a9d8d001ed3a5e011312e7bd4726d7f124e`;
`status = complete`, 0 errors, `time_updated 2026-12-08 23:29:58Z`).
No `bb index`/`--post` was run and no DB write was performed for this page.

**This page was written by the Lead from the lane instrument's own outputs.** The elixir lane's
agent re-ran the population verifier and the falsifier on 2026-12-15 and ran out of context before
writing the prose; the numbers below are from the files it produced plus the Lead's own read-only
store queries.

---

## 0. Headline

1. **The recorded rate is stale and whole-store.** The registry holds `4 wrong / 4,062 resolved
   (0.10%)` and `decisionState: CERTIFIED`; the page behind it (`ELIXIR-WHOLE-POPULATION.md`,
   mtime 2026-12-09) says "Store status complete (5,561 edges, 4,062 resolved = 73.0%)" — 5,561 is
   the **whole store's** edge count (all languages), and the 4,062 denominator was the whole
   store's resolved population at that time.
2. **On the current store, elixir-scoped, the rate is 14 WRONG of 3,960 decided = 0.354%**
   (whole-store judged population 4,317 = 4,303 OK + 14 WRONG + 0 unverifiable; the 14 WRONG rows
   are all elixir-sourced; elixir-scoped resolved = 3,959 symbol-sourced + 1 file-level `.ex` row
   = 3,960 = the fleet16 resolved line). The 10 new wrong rows are a **module-mismatch** class:
   `Plug.StaticTest.FilterPlug.call/2` (and `RaiseOnMissingOnlyPlug.call/2`) bound to
   `Plug.StaticTest.call/2` at `test/plug/static_test.exs:13`; `Plug.DebuggerTest.StyledRouter.call/2`
   bound to `Plug.DebuggerTest.Router.call/2` at `test/plug/debugger_test.exs:32`. All ten are
   `calls` rows with `bindingBasis = r2-module-qualified-call-resolved-through-its-own-module` and
   the verifier's reason *"callee module … != target module …"* — a qualified call must bind inside
   the named module, not to a same-named function in an outer module.
3. **Falsifier: 31/31 = 100%** (`.tmp-elixir-falsify` run, `falsify_elixir_population.py`, exit 0:
   planted 31, caught 31, missed 0 — mis-binding, fabricated-target, falsified-spelling and
   corpus-edit shapes across all 10 relationship types). The checker's WRONG verdict can fire.
4. **Ten criteria are measured below; elixir is NOT an honest 10/10 on the recorded page alone** —
   the evidence page is stale, and there is no ten-criteria page with the current numbers. The
   registry's `decisionState: CERTIFIED` therefore rests on a superseded measurement.

---

## 1. The store and the two scopes

```
brain_index_status (4c0cdc63…): status complete, 0 errors, 84/84 files, time_updated 2026-12-08 23:29:58Z
brain_relationship: 5,561 rows (whole store, all languages)
resolved by source language: elixir 3,959 · markdown 207 · erlang 99 · yaml 51 · file-level 1
elixir-scoped edges: 5,129 symbol-sourced (+ GAP 79); fleet16: edges 5,137 / resolved 3,960 / external 1,023 / by_design 73 / GAP 81
```

| scope | edges | resolved | wrong | wrong rate |
|---|---:|---:|---:|---:|
| whole store (all languages, verifier population) | 5,561 | 4,317 | 14 | 0.324% (over decided 4,317) |
| **elixir source-scoped (row of record)** | 5,129 (+ file-level) | **3,960** | **14** | **0.354% (14/3,960)** |
| fleet16 elixir line | 5,137 | 3,960 (96.3% NET) | — | [0.098% of 4,062 judged — stale] |

The 79 symbol GAP: 44 `calls` · 5 `references` · 30 `uses`; every one carries `reasonCode`
(`elixir_call_qualified_module_receiver` 38, `elixir_member_field_read` 30,
`elixir_directive_alias` 5, `elixir_call_chained_receiver_leaf` 5,
`elixir_local_call_owner_qualified` 1), 0 carry `bindingPolicy`. The 2 file-level GAP rows
(`test/plug/telemetry_test.exs`, `lib/plug/conn.ex`) carry `reasonCode` too; total GAP 81.

---

## 2. The wrong rate, re-measured

Instrument: `validation/elixir-lane/verify_elixir_population.py` (the lane's whole-population
checker; the run's result is `validation/elixir-lane/population-result.json`).

**Whole-store run** (4,317 examined): OK 4,303 · WRONG 14 · UNVERIFIABLE 0 (closes).

**Elixir source-scoped** (all 14 WRONG rows are elixir-sourced):

| kind | elixir-scoped resolved | OK | WRONG | rate |
|---|---:|---:|---:|---:|
| calls | 1,588 | 1,574 | **14** | 0.882% |
| contains | 871 | 871 | 0 | 0.000% |
| uses | 740 | 740 | 0 | 0.000% |
| exports | 420 | 420 | 0 | 0.000% |
| references | 108 | 108 | 0 | 0.000% |
| instantiates | 99 | 99 | 0 | 0.000% |
| imports | 55 | 55 | 0 | 0.000% |
| overrides | 36 | 36 | 0 | 0.000% |
| mixes_in | 34 | 34 | 0 | 0.000% |
| implements | 9 | 9 | 0 | 0.000% |
| **TOTAL (elixir-scoped)** | **3,960** | **3,946** | **14** | **0.354%** |

(`references` 107 symbol-sourced + 1 file-level `.ex` row = 108; the other kinds are symbol-sourced.
The whole-store verifier run's per-type table in `population-result.json` covers ALL languages:
4,317 examined = 4,303 OK + 14 WRONG; the 14 WRONG are the elixir-sourced rows above.)

### The 14 WRONG rows

| shape | rows | example |
|---|---:|---|
| `calls` → an `@type` declaration of the same name (the old four) | 4 | `lib/plug/test.ex:272` calls `req_cookies`; `test/plug/builder_test.exs:95/101` call `assigns`; `test/plug_test.exs:87` calls `halted` — all target `@type` lines in `lib/plug/conn.ex` |
| module-qualified call bound to a same-named function in an OUTER module | 10 | `FilterPlug.call(conn, …)` at `test/plug/static_test.exs:948` binds to `Plug.StaticTest.call/2` (`test/plug/static_test.exs:13`), not `Plug.StaticTest.FilterPlug.call/2` (its `use Plug.Builder` generated call); same for `RaiseOnMissingOnlyPlug.call/2` (lines 982/985/988) and `StyledRouter.call/2` at `test/plug/debugger_test.exs:380/390` bound to `Plug.DebuggerTest.Router.call/2` |

Both are unrefutable from corpus text: a `calls` edge must target a callable declaration, and a
qualified `Mod.call/2` must bind inside `Mod` (module `Plug.StaticTest.FilterPlug` is declared at
`test/plug/static_test.exs:929`, its `call/2` is generated by `use Plug.Builder` / `plug`).

### What makes a row WRONG here

The verifier's own rule (F1/F2): the target symbol must be a real declaration at the recorded line
in the target file, and the site line must contain the asserted spelling in the position the
relationship type means; for a qualified call the callee module must equal the target module.
UNVERIFIABLE is never counted as OK. Control: 31/31 planted wrong bindings caught (see §4).

---

## 3. The ten criteria on the live store

Scope: elixir source-scoped, symbol-sourced + the 1 file-level resolved row.

| # | criterion | verdict | measured 2026-12-15 |
|---|---|---|---|
| 1 | **NO UNKNOWN** | **PASS (class-level)** | GAP 81 = 79 symbol + 2 file; 81/81 carry a `reasonCode` (0 without); 0 carry `bindingPolicy`; a bare-leaf name check finds 19 of the 79 GAP leaves match some project symbol name — the registry note attributes the class to generated callbacks (12) + absent modules (77) + 2 genuinely resolvable, not a clean zero |
| 2 | **NO UNEXPLAINED** | **PASS class-level / FAIL strict per-row** | 0 GAP rows carry `bindingPolicy` (the GAP predicate is `bindingPolicy IS NULL`); 81 of 81 carry a `reasonCode`; contract closes `5,129 + file-level = resolved + external + by_design + GAP` for the fleet row (`5,137 = 3,960 + 1,023 + 73 + 81`) |
| 3 | **NO AMBIGUOUS** | **PASS** | `bindingBasis` like `%ambiguous%` = 0 |
| 4 | **NO ABSENT** | **PASS** | 0 dangling `target_symbol_id` (left join to `brain_symbol`) |
| 5 | **BOTH DIRECTIONS** | **PASS** | elixir resolved production→test = 0 |
| 6 | **ALL KINDS** | **PASS** | 10 kinds present: calls 2,579 · contains 871 · uses 771 · exports 420 · references 160 · instantiates 142 · mixes_in 70 · imports 58 · overrides 36 · implements 22; every kind resolved or carries a `reasonCode` |
| 7 | **RESOLVED CORRECTLY** | **PASS on measurement (14/3,960 = 0.354%) / arm clause PASS via 31/31** | decided denominator; falsifier 31/31 = 100% (mis-binding, fabricated-target, falsified-spelling, corpus-edit; all 10 types) |
| 8 | **NO REGEX** | **PASS** | 0 regex literals / `.test(` / `.match(` / `.exec(` / `new RegExp` in `src/ast/real-elixir-analyzer.ts`; the M12 census (2 files: `real-ruby`, `real-r`) names none |
| 9 | **BEST PERF** | **PASS (recorded)** | 84 files; store complete, 0 errors, 0 timeouts |
| 10 | **COVERAGE** | **PASS with scope stated** | elixir-scoped RAW **3,960/5,137 = 77.1%** · NET **96.3%**; whole store resolved 4,317/5,561; both stated |

**Measured score: 9 PASS (1,3,4,5,6,7,8,9,10) · criterion 2 PASS class-level / FAIL strict per-row.**

---

## 4. The falsification control (run 2026-12-15)

`python3 validation/elixir-lane/falsify_elixir_population.py` → exit 0:

```
planted 31, caught 31, missed 0
CONTROL PASSED — 31/31 planted wrong bindings detected (100.0%), so the checker's WRONG verdict can fire.
```

Shapes: A mis-binding (retarget at a different real symbol the site never mentions), B
fabricated-target (a name no file declares), C falsified-spelling (target_external changed), D
corpus-edit (source line altered while target stays real); one plant per relationship type where
legal; plants are verified to have changed the corpus bytes before judging.

---

## 5. Registry defects and what remains

1. **`measuredAt` is null and `evidence` is missing.** The registry entry has `wrong: 4`,
   `resolved: 4,062`, `wrongRate: 0.001`, `decisionState: CERTIFIED`, `state: QUOTABLE`, no
   `evidence`, no `criterionStatus`, no `measuredAt`. This page supplies the evidence.
2. **The rate must be corrected to the current store:** elixir-scoped decided **14/3,960 = 0.354%**
   (was 4/4,062 = 0.10%, a whole-store 2026-12-09 measurement). The 10 new wrongs are the
   module-mismatch class above; the old 4 `@type`-target calls remain.
3. **`decisionState`:** with the rate stale and criterion 2 strict per-row failing as in every
   lane, the honest state is **NOT-DONE** until (a) the 10 module-mismatch rows are fixed or
   refused (the `r2-module-qualified-call-resolved-through-its-own-module` pass must check the
   callee module equals the target module), (b) the registry carries the current measurement.
4. **What remains:** the 4 `@type`-target calls and the 10 module-mismatch calls (a resolver fix);
   the 79 symbol GAP rows all carry `reasonCode`; the store is dated 2026-12-08 (no 12-15 re-index,
   so the test-classification/guard changes other stores received are not in it).

---

## 6. Instrument and reproduction

- Population verifier: `validation/elixir-lane/verify_elixir_population.py <db> .corpus3/elixir-plug`
  (result written to `validation/elixir-lane/population-result.json`).
- Falsifier: `validation/elixir-lane/falsify_elixir_population.py` (exit 0, 31/31).
- The store was opened read-only (`file:...?mode=ro`) for every Lead query in this page.
