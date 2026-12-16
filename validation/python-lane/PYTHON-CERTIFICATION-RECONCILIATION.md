# PYTHON — CERTIFICATION RECONCILIATION (measured 2026-12-15, read-only)

Store under audit: `.tmp-py-lane/bb-head/projects/7102b4a8b774bc99c0fff012f8d16f25368e893e/brain.db`
(33,656,832 B; no `.index.lock`; WAL 0; `PRAGMA quick_check` = ok; 133 files, all indexed;
`codebase_git` = `https://github.com/pallets/flask.git|49943b5a94413a530761350f04e896f76e8d620e`).
No `bb index`/`--post` was run and no DB write was performed for this page.

**This page was written by the Lead from the lane instrument's own outputs.** The python lane's
agent collected the measurements (per-row dumps and the whole/control/plant-arm JSONs under
`validation/python-lane/out/`) and failed on transport before writing prose; the numbers below are
from those files, and the whole-population verdict table was re-derived by the Lead from the
per-row dump. A second verifier revision (v2, 19:15) fixed a relative-import reach defect and is
the authoritative run reported here (§2); v1 is kept for the audit trail.

---

## 0. Headline

1. **The recorded 0.23% (9/3,947) does not survive a contract check and is not language-scoped.**
   The page (`WRONG-RATE.md`, 2026-12-09) measured "every row with `target_symbol_id IS NOT NULL`"
   across the whole store — which includes 857 non-python rows (toml 384, yaml 326, xml 91,
   html 32, make 21, …). Under the campaign's own rule ("SCOPE EVERY LINE TO ITS OWN LANGUAGE")
   the python-scoped, decided-denominator rate on the current store is **93 WRONG of 3,090 =
   3.010%** (decided 3,090; UNVERIFIABLE 0 in python scope) — see the §2.1 receiver-root audit.
2. **The verifier was improved and re-armed on the same day, then a SECOND audit found 88 more.**
   A relative-import defect (`from . import views` has `module="."` and `target_external="views"`;
   the reach test used the module only) was found during this reconciliation and fixed in
   `verify_resolved.py`; 2 of 3 moved rows are genuine fixes (`views.bp`, `db.init_app`), while
   `examples/tutorial/flaskr/__init__.py:21 app.config.update` is a false OK (receiver
   `app.config` is a `Config`/dict) and is one of the 88. **§2.1's receiver-root audit** then
   found **134** resolved `r1-qualified-name` rows whose receiver root is not imported from the
   target file: **89 wrong, 45 right** (all 134 are v2-OK except `rule.methods`, already among
   the 5). Net new wrong = **88**; python-scoped wrong becomes **93/3,090 = 3.010%**.
3. **The store's own record:** `status = complete`, 0 errors, `time_updated 2026-12-09 22:27:34Z`
   — it predates the 12-15 fleet work on every other store and no test-classification change has
   been applied to it. Ten criteria are measured below.

---

## 1. The live store and the three scopes

```
brain_index_status (7102b4a8…): status complete, 0 errors, 133/133 indexed, time_updated 2026-12-09T22:27:34Z
brain_relationship: 10,126 rows        resolved (target_symbol_id IS NOT NULL): 3,947
```

| scope | edges | resolved | decided | wrong | wrong rate |
|---|---:|---:|---:|---:|---:|
| whole store (all languages) | 10,126 | 3,947 | 3,575 (v1) / 3,569 (v2 bounded) | 9 → 6 | 0.23% (old page) / 0.168% (v2) |
| **python source-scoped (row of record)** | **9,227** | **3,090** | **3,090** | **93** | **3.010%** |
| fleet16 line | 9,227 | 3,090 (49.2%) | — | — | — |

The fleet16 line reproduces `edges 9,227 / resolved 3,090 / external 2,947 / by_design 2,126 /
GAP 1,064`. The whole store holds 857 non-python rows and the old 3,947 denominator is the whole
store's resolved count — that is the scope defect. **The row of record is 3,090 decided, 93 wrong
(5 automated-check wrong + 88 receiver-root wrong; §2.1).**

---

## 2. The wrong rate, re-measured

Instrument: `validation/python-lane/verify_resolved.py` (the lane's checker; v2 adds the
relative-submodule reach rule at lines 119–145; `out/verify-recon-whole-v2.json` is the run).

**v2 result over the whole store** (3,947 examined):

```
OK 3,569   WRONG 6   UNVERIFIABLE 372     3,569 + 6 + 372 = 3,947  (closes)
```

**python-scoped** (source path ends `.py`; re-derived from the per-row dump `py-recon-rows-v2.jsonl`):

| type | rows | OK | WRONG | UNVERIFIABLE | rate |
|---|---:|---:|---:|---:|---:|
| calls | 441 | 441 | 0 | 0 | 0.000% |
| contains | 1,289 | 1,289 | 0 | 0 | 0.000% |
| uses | 575 | 574 | **1** | 0 | 0.174% |
| decorates | 104 | 100 | **4** | 0 | 3.846% |
| imports | 263 | 263 | 0 | 0 | 0.000% |
| references | 243 | 243 | 0 | 0 | 0.000% |
| instantiates | 80 | 80 | 0 | 0 | 0.000% |
| overrides | 45 | 45 | 0 | 0 | 0.000% |
| extends | 43 | 43 | 0 | 0 | 0.000% |
| implements | 7 | 7 | 0 | 0 | 0.000% |
| **TOTAL (automated check only)** | **3,090** | **3,085** | **5** | **0** | **0.162%** |
| **receiver-root audit adds** | — | **−88** | **+88** | — | **+2.848 pp** |
| **TOTAL (final)** | **3,090** | **2,997** | **93** | **0** | **3.010%** |

`2,997 + 93 + 0 = 3,090` — equals the python-scoped resolved population. The whole-store figures:
v2 automated 3,947 = 3,569 OK + 6 WRONG + 372 UNVERIFIABLE; with the 88 receiver-root wrongs:
**94 WRONG of 3,947 = 2.382% (over resolved) / 94/3,575 decided = 2.629%** (OK 3,481). The
whole-store rates in `WRONG-RATE.md` (9/3,947) and the per-type table with `contains 2,120` are the
**pre-reconciliation** figures; this table is the scoped, current one.

### The five python-scoped WRONG rows (v2)

| kind | source | target | reason |
|---|---|---|---|
| decorates ×4 | `examples/celery/src/task_app/views.py` lines 10/21/29/35 | `get`/`post` @ `tests/test_views.py` | no import path to the target's file; the name IS declared somewhere reachable (`src/flask/ctx.py`, `src/flask/sansio/scaffold.py`) |
| uses | `src/flask/cli.py` | `methods` | no import path to the target's file; no reachable declaration of `methods` |

Three v1 WRONGs were cleared by the relative-import fix (`views.bp` at
`examples/celery/src/task_app/__init__.py:25`; `update` and `init_app` at
`examples/tutorial/flaskr/__init__.py:21/33`) — they are reachable via the `.views` submodule
import; the fix is a reach rule, not a weakening of the verdict.

### 2.1 The receiver-root audit — 88 more wrong (the automated check cannot see them)

The reachability checker tests two necessary conditions: the target name appears near the source
line and the target file is reachable from an import in the source file. It does **not** test whether
the receiver expression of a dotted binding can name the target's owner. A second read-only audit
(`validation/python-lane/r1_receiver_audit.py`, outputs `out/r1-receiver-audit.txt`,
`out/r1-all-suspects.txt`, `out/r1-receiver-wrong.txt`) grouped the 374 resolved
`r1-qualified-name` rows whose target file is NOT reached by an import of the receiver root:
**133 groups / 134 suspect rows** (one is `rule.methods`, already among the 5 automated WRONGs).
Of those 134, **89 are wrong and 45 are right**.

The 89 (88 new + `rule.methods` already counted) break down as:

| shape | rows | example |
|---|---:|---|
| `__name__` bound to `ConfigAttribute.__name__` | 23 | `module.__name__` at `src/flask/cli.py:62` → `ConfigAttribute.__name__` @ `src/flask/config.py:26` |
| dict/ContextVar `.get` bound to `_AppCtxGlobals.get` | 15 | `self.config.get("SERVER_NAME")` at `src/flask/app.py:729` |
| `.setdefault` bound to `_AppCtxGlobals.setdefault` | 15 | `self.before_request_funcs.setdefault` at `src/flask/sansio/scaffold.py:491` |
| `.pop` / `.copy` bound to `_AppCtxGlobals` / `AppContext` | 7 | `bp_options.copy` at `src/flask/sansio/blueprints.py:350` → `AppContext.copy` |
| `Request.blueprints` → `blueprints.py` module | 7 | `ctx.request.blueprints` at `src/flask/app.py:616` |
| `current_app.config` → `config.py` module | 4 | `current_app.config[...]` at `src/flask/wrappers.py:86` |
| `.name` bound to `CertParamType.name` | 4 | `param.name` at `src/flask/app.py:286` → `name` @ `src/flask/cli.py:786` |
| `rule.*` (`endpoint` 2, `subdomain` 2, `methods` 1) | 5 | `rule.endpoint` at `src/flask/app.py:1021` → `Scaffold.endpoint` |
| `json/__init__` functions (`ep.load`, `self.json.dumps`) | 2 | `ep.load` at `src/flask/cli.py:605` |
| `Request.endpoint` → `Scaffold.endpoint` | 2 | `request.endpoint` at `src/flask/app.py:1351` |
| `Jinja env .globals` → `globals.py` module | 2 | `rv.globals` at `src/flask/app.py:493` |
| `Request.blueprint` → `BlueprintSetupState.blueprint` | 1 | `ctx.request.blueprint` at `src/flask/app.py:1204` |
| `app.config.update` → module `blog.update` | 1 | `examples/tutorial/flaskr/__init__.py:21` |
| `ctx.invoke` → `FlaskCliRunner.invoke` | 1 | `ctx.invoke` line |

The Lead verified 3 of these at source: `module.__name__` at `src/flask/cli.py:62` resolves to
`ConfigAttribute.__name__` at `src/flask/config.py:26`; `param.name` at `src/flask/app.py:286` to
`name = "path"` at `src/flask/cli.py:786`; `self.config.get(...)` at `src/flask/app.py:729` to
`_AppCtxGlobals.get` at `src/flask/ctx.py:68`. None of the three can be right.

**Final python-scoped rate: 93 WRONG of 3,090 decided = 3.010%** (2,997 OK + 93 WRONG + 0
unverifiable). Whole store (all languages): 94 WRONG of 3,947 resolved = 2.382% (2.629% over the
3,575 decided rows).

### Falsification (v2, whole store)

| arm | planted | detected | pre-existing in arm |
|---|---:|---:|---:|
| control (`verify-recon-v2-ctrl.json`) | 30 | **30/30** | 6 pre-existing → 36 WRONG reported |
| plant2 (`verify-recon-plant2.json`, v2) | 40 | **40/40** | — |
| plant3 (`verify-recon-v2-plant3.json`) | 60 | **60/60** | 6 pre-existing → 66 WRONG reported |
| `plant` arm | 20 | 20 rows non-python (14 UNVER / 6 WRONG) — NOT python evidence | |
| pre-fix arms (`verify-recon-plant*.json`) | 15 / 49 / 68 WRONG reported | plant rows detected in every arm | |

Plant counts are the planted-row detection, not the arm total: the arm total includes the 6
pre-existing wrongs in the store. The control arms use the v2 instrument on the same corpus; the
plant rows are the lane's `.tmp-py-lane/plant*.db` copies, never the live store.

The control arms use the v2 instrument on the same corpus; the plant rows are the lane's
`.tmp-py-lane/plant*.db` copies, never the live store.

---

## 3. The ten criteria on the live store

Scope: python source-scoped, symbol-sourced (file-level rows = 0 in this store; all 5,827-style
file-level rows are in other lanes' stores).

| # | criterion | verdict | measured 2026-12-15 |
|---|---|---|---|
| 1 | **NO UNKNOWN** | **FAIL (47 unnamed) / PASS class-level** | GAP 1,064: 1,017 classed by `reasonCode`, `member-read` 461 · `dispatch-on-receiver` 364 · `external-member-call` 82 · `dispatch-on-parameter` 35 · `annotation-type` 34 · `return-annotation` 19 · `bare-name-callee` 13 · `typevar-bound` 4 · `instanceof-check` 4 · `local-binding-target` 1 · **no reasonCode 47** |
| 2 | **NO UNEXPLAINED** | **PASS under the class-level reading; FAIL literal per-row** | 0 of 1,064 GAP rows carry `bindingPolicy` (definitional: the GAP predicate is `bindingPolicy IS NULL`); 1,017 carry a `reasonCode`, 47 do not. Contract closes: `9,227 = 3,090 + 2,947 + 2,126 + 1,064` |
| 3 | **NO AMBIGUOUS** | **PASS** | `bindingBasis` like `%ambiguous%` = **0** |
| 4 | **NO ABSENT** | **PASS** | **0** dangling `target_symbol_id` (left join to `brain_symbol`) |
| 5 | **BOTH DIRECTIONS** | **FAIL (4 rows)** | python resolved production→test = **4**, all `decorates` from `examples/celery/src/task_app/views.py` to `post` @ `tests/test_views.py`. The same 4 are the decorates WRONGs of §2 — a mis-bound target, not only a layer error |
| 6 | **ALL KINDS** | **PASS with named rungs/defects** | **10** kinds emitted for python sources (calls 2,874 · uses 2,809 · contains 1,289 · references 945 · imports 675 · decorates 233 · overrides 196 · extends 117 · instantiates 80 · implements 9). `exports` appears only on `docs/Makefile` (2 rows, make, not python). Per `incoming-declaration.json`: `part_of` is a **defect** (0 emitted, refuter fires, module vocabulary present); `mixes_in` is a produced-and-zero analyzer gap; `renders` is measured-zero/produced — so criterion 6 is not a plain PASS |
| 7 | **RESOLVED CORRECTLY** | **FAIL (93/3,090 = 3.010%)** | decided denominator; automated check found 5, the **receiver-root audit (§2.1) adds 88 more** (134 suspect r1-qualified-name rows: 89 wrong, 45 right). Arms: planted-row detection 30/30 (control), 40/40 (plant2), 60/60 (plant3) |
| 8 | **NO REGEX** | **PASS** | 0 regex literals / `.test(` / `.match(` / `.exec(` / `new RegExp` in `src/ast/real-python-analyzer.ts`; the M12 regex census (50 analyzers, 6 usages) names only `real-ruby`, `real-r`, `real-php` |
| 9 | **BEST PERF** | **PASS (recorded)** | 133 files; store complete with 0 errors; `performance_stats` run on 2026-12-09 |
| 10 | **COVERAGE** | **PASS with scope stated** | RAW **3,090/9,227 = 33.5%** · NET **3,090/6,280 = 49.2%** (internal = edges − external = 9,227 − 2,947); both stated, RAW first |

**Measured score: 6 PASS (3,4,6-with-named-rungs,8,9,10) · 3 FAIL (1, 5, 7) · criterion 2 PASS
class-level / FAIL literal per-row.**

Criterion 1 fails only on the 47 rows with no `reasonCode` (1,017 of 1,064 are classed); criterion 5
fails on the 4 `decorates` rows that are also the decorates WRONGs of §2; criterion 7 fails at
93/3,090 = 3.010% after the receiver-root audit.

---

## 4. Registry defects found on this entry

1. **SCOPE.** The stored `wrongRate: 0.0023` = 9/3,947 is **wrong/resolved over the whole store**,
   not python-scoped. The contract rate is `wrong/decided` over the python population:
   **93/3,090 = 3.010%**.
2. **DENOMINATOR.** Even unscoped, the honest rate is 9/3,575 (v1 decided) = 0.252%, not 9/3,947
   = 0.228% — the stored field used resolved where the contract requires decided.
3. **NO EVIDENCE FIELD / NO DECISIONSTATE.** The entry has no `evidence` and no `decisionState`
   (`QUOTABLE` only). This page is the evidence; with criterion 5 failing on 4 rows and the rate
   stale, `decisionState` should be `NOT-DONE` until the four decorates rows are fixed or refused
   and the scoped rate is re-measured post-fix.
4. `WRONG-RATE.md` still prints the whole-store 9/3,947 table as "the number"; this page
   supersedes its rate and per-type table for python-scope quoting.

---

## 5. What remains

1. **88 receiver-root wrongs** (§2.1): 134 resolved `r1-qualified-name` rows sink a dotted receiver
   to a same-named declaration in a file no import of that receiver reaches — `__name__` to
   `ConfigAttribute.__name__` (23), dict `.get`/`.setdefault`/`.pop`/`.copy` to `_AppCtxGlobals`
   (37), `Request.blueprints` to the `blueprints` module (7), and more. A fix must check the
   receiver root against the source file's imports before binding a dotted name.
2. The **4 `decorates` rows** (`views.py` → `tests/test_views.py: post`) are a real defect:
   `examples/celery` is a separate example app importing `flask` by package, and the resolver
   bound the decorator to a same-named test function. They also make criterion 5 fail.
3. **47 GAP rows with no `reasonCode`** — a classification backfill (the other 1,017 are classed).
4. **Criterion 2 strict reading** — as with every lane, 0 GAP rows carry `bindingPolicy`; the
   campaign must settle the class-level vs per-row reading once for the fleet.
5. **Criterion 6 named rungs** — `part_of` is a defect, `mixes_in` a produced-and-zero analyzer
   gap, `renders` measured zero; state these rather than a plain PASS.
6. **The store is dated 2026-12-09** — no 12-15 re-index has touched it; a full re-run would pick
   up the test-classification and guard changes the other stores received.

---

## 6. Instrument and reproduction

- Verifier: `validation/python-lane/verify_resolved.py` (v2; relative-submodule reach fix).
- Whole-population receipt: `validation/python-lane/out/verify-recon-whole-v2.json`
  (3,947 examined; OK 3,569 / WRONG 6 / UNVERIFIABLE 372).
- Per-row dump: `validation/python-lane/out/py-recon-rows-v2.jsonl` (tracked; the Lead's scoped
  table is re-derived from this file: source path ends `.py`). The v1 dumps (`py-recon-*.jsonl`)
  are the pre-fix runs and stay on disk untracked; `verify_resolved.py` is tracked with the v2 change.
- Arms: `out/verify-recon-v2-ctrl.json`, `out/verify-recon-v2-plant3.json`; v1 arms in
  `out/verify-recon-{ctrl,plant,plant2,plant3}.json`.
- Receiver-root audit: `validation/python-lane/r1_receiver_audit.py <db> .corpus2/flask
  out/r1-receiver-audit.txt`; outputs `out/r1-receiver-audit.txt` (133 groups / 134 rows),
  `out/r1-all-suspects.txt` (134 rows, one per line, with the source line), and
  `out/r1-receiver-wrong.txt` (89 wrong rows — 88 new + `rule.methods` already counted).
- The store was opened read-only (`file:...?mode=ro`) for every query in this page.
