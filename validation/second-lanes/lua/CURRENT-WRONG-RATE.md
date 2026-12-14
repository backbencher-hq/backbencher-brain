# lua criterion-4 — CURRENT honest wrong-rate, and the arm split

**Lane:** lua (second-lanes) · **Store:** `.tmp-s2-lua/projects/5762de0255…/brain.db` (re-indexed 2026-12-14)
**Corpus:** `<corpus-root>/bb_tests/repositories/plenary.nvim` (113 `.lua` files)
**Oracle:** `validation/second-lanes/lua/oracle-lua.ts` · **Falsifier:** `verify-arm2-param-scope.ts`

---

## 1. The number

| | decided | wrong | rate |
|---|---:|---:|---:|
| criterion-4 as last recorded | 967 | 43 | **4.447 %** |
| **current, after the ARM 2 parameter guard** | **963** | **41** | **4.258 %** |

The 4.447 % **was not** a stale-store artefact and **was not** dissolved by the resolver fixes:
the store was already at 4.447 % on 2026-12-14. What the guard changes is the *composition*, not the
headline — the ANALYZER's real defect count falls from 39 to 36 while the *instrument's* own phantom
misses (4) and its two silent false passes (2) move to their honest places. See §4.

### Arm split (current)

| arm | what it asks | decided | wrong |
|---|---|---:|---:|
| ARM 1 plant-target | in-corpus `require("X")` must bind to `X`'s file | 146 | **36** |
| ARM 2 plant-plant | declaration exists as a symbol; bare call binds | 808 | **2** |
| ARM 3 control-open | a foreign-module call must not bind to a project symbol | 9 | **3** |
| | | **963** | **41** |

---

## 2. ARM 1 — 0 unbound requires; all 36 are cross-file mis-binds

**The question "does the target module exist on disk but the store bound nothing?" is answered: NO.**
The oracle itself reports `[arm1-breakdown] 36 cross-file mis-bind · 0 unbound/contradictory`, and an
independent probe confirms it. All ten distinct `want` modules below exist on disk, and the store emits
a row for every one of them — the row simply points somewhere else.

```
EXISTS lua/say.lua            EXISTS lua/plenary/compat.lua       EXISTS lua/plenary/errors.lua
EXISTS lua/luassert/assert.lua EXISTS lua/plenary/async/util.lua  EXISTS lua/plenary/vararg/init.lua
EXISTS lua/luassert/spy.lua    EXISTS lua/luassert/namespaces.lua EXISTS lua/plenary/window/border.lua
EXISTS lua/plenary/async_lib/util.lua
```

So there is **no "real miss" to report in the sense the task asked for**. What exists instead is worse:
the row carries the *correct* claim and points at the *wrong* file in the same breath.

### 3 examples (module spelling · source file · line)

| # | module spelling | source file | line | claimed | actually bound to |
|---|---|---|---|---:|---|
| 1 | `plenary.compat` | `lua/plenary/scandir.lua` | 4 | `lua/plenary/compat.lua` | `lua/plenary/job.lua` |
| 2 | `luassert.namespaces` | `lua/luassert/util.lua` | 313 | `lua/luassert/namespaces.lua` | `scripts/generate_luassert_types.lua` |
| 3 | `plenary.async.util` | `lua/plenary/async/api.lua` | 1 | `lua/plenary/async/util.lua` | `lua/luassert/util.lua` |

Two more, same shape: `say` from `lua/luassert/assert.lua:1` → `lua/luassert/array.lua`, and
`plenary.vararg` from `tests/plenary/rotate_spec.lua:1` → `lua/plenary/async/async.lua`.

The cause is uniform and is NOT module resolution: every collision is a **leaf collision**.
`util`, `assert`, `spy`, `compat`, `async`, `namespaces`, `border`, `errors`, `vararg`, `say` are
chosen by leaf name, and a later ladder pass re-binds after the claims pass has detached.

---

## 3. ARM 3 — 3 wrong bindings, all modules the corpus LACKS (the serious class)

Every ARM 3 row is the **wrong-binding/serious** kind, not an in-corpus mis-resolution:

| # | module spelling | source file | line | bound to |
|---|---|---|---:|---|
| 1 | `ffi` (LuaJIT builtin — no `lua/ffi.lua`, no `lua/ffi/init.lua`) | `lua/plenary/path.lua` | 439 | `ffi` in `lua/plenary/strings.lua` |
| 2 | `ffi` | `lua/plenary/scandir.lua` | 335 | `ffi` in `lua/plenary/strings.lua` |
| 3 | `jit.profile` (LuaJIT builtin — no `lua/jit/profile.lua`) | `lua/plenary/profile/p.lua` | 45 | `profile` in `lua/plenary/profile.lua` |

Verified absent on disk: `lua/ffi.lua`, `lua/ffi/init.lua`, `lua/jit.lua`, `lua/jit/profile.lua` all
`No such file or directory`. Rows 1–2 bind a **luajit C-library require** to a local
`local ffi = require "ffi"` alias that exists in an unrelated file (`strings.lua:15`) purely because
the leaf matches. Row 3 binds a **`jit.profile`** require to `local profile = {}` in
`lua/plenary/profile.lua:1` — again leaf only.

Zero ARM 3 rows are in-corpus mis-resolutions.

---

## 4. The `importProjectFile` mismatch class (PROPOSAL-i13-claim-guard) — 36 rows

### 36 rows, not 52 — the difference is the local alias

The claim guard's question is: *does a row name file A in `metadata.importProjectFile` while
`target_symbol_id` points into file B?* The exact partition of the 179 `imports` rows:

| class | count |
|---|---:|
| `importProjectFile` set (a claim exists) | 159 |
| no claim at all (nothing to check) | 20 |
| **of the 159 claimed rows** | |
| bound, claim agrees with bound file | 60 |
| unbound (nothing bound; see below) | 47 |
| **bound to a file other than the claim** | **52** |
| — of which bind into the REQUIRING file (the local alias — defensible) | 16 |
| — **of which bind into a THIRD file (A ≠ B ≠ src) — the i13 class** | **36** |

**36 is the precise value of applying PROPOSAL-i13-claim-guard.** It is exactly ARM 1's 36 wrong rows:
the two sets are the same rows, which is the strongest available confirmation that ARM 1 is measuring
one real defect and not 36 accidents. All 36 name file A **existing on disk** (0 of them have a missing
claim target), so "the claim is not checkable here" explains none of them.

The 47 unbound-but-claimed rows are **not** misses, and this is the one place the "exists on disk but
nothing bound" test misfires: 34 of them are a `local f = require "plenary.functional"` alias, where the
thing that binds the name is a **local variable**, not a project symbol. Requiring a symbol there would
be the ledger-1.52 #4 mistake in reverse. Sample (all verified in source):

```
lua/plenary/iterators.lua:9    local f = require "plenary.functional"
lua/plenary/job.lua:5          local F = require "plenary.functional"
lua/plenary/run.lua:1          local floatwin = require "plenary.window.float"
lua/luassert/init.lua:11       require('luassert.matchers')          -- bare side-effect require
```
`lua/plenary/functional.lua` holds `f`, `kv_pairs`, `bind_n`, `partial`, …, so a symbol COULD be bound;
the alias simply has no project symbol to point at.

Note on how this was measured: 159 of the 179 `imports` rows carry a **NULL `source_symbol_id`** (the
159 claimed rows are exactly the ones with a null source), so a plain SQL `JOIN brain_symbol` sees only
20 rows and reports 3 mismatches. Recovery from the row id (the oracle's own `sourceFileOf`) is
required; with it the count is 52 total, of which 16 local-alias and 36 genuine. That difference is an
instrument trap worth recording.

---

## 5. Was there a real defect? Yes — in the ORACLE, not the analyzer. Fixed.

ARM 2 scored a bare call by NAME against the corpus's unique declaration, with **no parameter guard** —
while ARM 3 has always had exactly that guard (`arm3: receiver is a parameter/local in scope of its
file`, 671 rows). Consequences, both measured:

* **4 phantom misses** — `calls:fn` at `fun.lua:11`, `functional.lua:24`, `job.lua:595`, `job.lua:619`.
  Each is a call of the **parameter** `fn` (`function M.arify(fn, argc)`); the only corpus
  `local fn = function()` is an unrelated `tests/plenary/async/util_spec.lua:9`.
* **2 silent FALSE PASSES** — `fun.lua:18` `map` (parameter of `M.create_wrapper(map)`, line 15) and
  `job.lua:333` `cb` (parameter of `local on_output = function(self, result_key, cb)`, line 285) are
  bound ACROSS FILES by leaf collision to `lua/plenary/iterators.lua` and `lua/plenary/async/util.lua`.
  ARM 2 scored both as correct. These are real analyzer mis-binds hidden inside a pass.

**Fix** (`oracle-lua.ts`): a hoisted `paramByFile` map (parameters, `for` vars, implicit `self` — NOT
ordinary `local`s, which would withdraw 124 correctly-bound rows) and a guard in ARM 2 that splits the
two outcomes rather than lumping them:

* unbound → **undecidable**, excluded (the store was right; the oracle was wrongly scoring it)
* bound into another file → **scored WRONG** (an exclusion would hide the collision)

**Falsifier** `verify-arm2-param-scope.ts` — `npx tsx` it, exit 0. It runs the shipped oracle (GREEN)
and a copy with the guard disarmed (RED), so it cannot pass against the unfixed file:

```
GREEN  decided=963 >= 500 floor · no `fn` miss survives · 2 collisions scored · 0 parameter misses spam
RED    reproduces the 4 `fn` phantom misses and does NOT report the 2 collisions · 43/967 = 4.447%
       no lua analyzer under src/ was edited
```

### No analyzer defect was fixed, and none should be
The remaining 41 wrong rows are **100 % binding-ladder defects** (`imports` + `calls`), all of the
"correct or absent stronger evidence, outvoted by a leaf match" shape. The one fix that addresses 36 of
them is the **not-yet-applied** PROPOSAL-i13 claim guard, which requires editing
`src/ast/parallel-indexer.ts` — out of this lane's write scope and explicitly forbidden here.
The fix above is confined to the oracle: `git status` confirms **no** `src/ast/real-lua-analyzer.ts`
or `src/ast/lua-*.ts` change.

---

## 6. Honest bottom line

* **Current rate: 4.258 % (41 / 963)** — quotable, above the ≥500 floor.
* **36 of 41** wrong rows are the single i13 claim-guard class, worth ~3.7 points if applied.
* **2 of 41** are ARM 2 parameter-leaf collisions (`map`, `cb`) — a genuinely new, previously hidden
  class the instrument was scoring as PASS.
* **3 of 41** are ARM 3 LuaJIT-builtin leaf collisions (`ffi` ×2, `jit.profile`).
* **No lua analyzer defect remains that this lane can prove and fix in scope.** The instrument had one;
  it is fixed and falsified.
