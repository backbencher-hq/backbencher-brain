# Cross-language validation — the proving ground

**Question this answers:** bb claims cross-language code intelligence as its core
feature. Does it work? Measured on real polyglot repositories, not on bb's own
95%-TypeScript repo.

**Headline: cross-language is ABSENT.** Across three real polyglot corpora and
**1,578,577 stored edges**, bb flags **0** cross-language edges
(`is_cross_language = 1` on 0) and writes **0** bridge mechanisms. The one corpus
that does contain real cross-language hand-offs — Android NDK, **1,627** `cpp → c`
edges — marks none of them: recall on that population is **0 of 1,627**, and
recall on hand-picked, provably-resolvable in-repo hand-offs is **0 of 49**.

Measured 2026-12-03, bb 0.2.4. Each repo was indexed into its **own isolated
`BB_DATA_DIR`** so the main index was never touched. Every read below opens the
database as `sqlite3.connect('file:...?mode=ro', uri=True)`.

> `PRELIM.md` in this directory is my working note from before the Android index
> landed; it carries a wrong headline total (1,646,594). **This file supersedes
> it** — the correct total is 1,578,577.

---

## Summary table

| repo | files | symbols | relationships | resolved | **xl population** | **flagged** | mechanisms | run state |
|---|---|---|---|---|---|---|---|---|
| bettercap | 1,985 | 54,799 | 92,665 | 17,784 (19.2%) | **0** | **0** | `{}` | **COMPLETE** ✅ |
| dotnet/aspnetcore | 9,335 / 11,875 | 133,510 | 847,056 | 11,101 (1.3%) | **0** | **0** | `{}` | INCOMPLETE ⚠️ |
| Android NDK | 5,657 / 5,660 | 283,280 | 638,856 | 50,318 (7.9%) | **1,627** | **0** | `{}` | PARTIAL ⚠️ |
| **total** | | **471,589** | **1,578,577** | 79,203 | **1,627** | **0** | `{}` | |

"xl population" = edges whose two endpoint files are in different language
families, computed with bb's own predicate copied verbatim from
`src/ast/cross-language-evidence.ts:708-709` (so it is the population the
product's own phase is supposed to mark). "flagged" = `is_cross_language = 1`.

**The two numbers that matter: 1,627 real cross-language edges exist. 0 are
marked. 0 bridge mechanisms were ever written in any repo.**

---

## 1. bettercap — COMPLETE ✅

```
cd /home/ishaq2321/bettercap
BB_DATA_DIR=/tmp/xl-bettercap bb index --no-setup
BB_DATA_DIR=/tmp/xl-bettercap bb index --post
```

The first run's post-processing died when another lane rebuilt `dist/` mid-run at
00:44:18 (`ERR_MODULE_NOT_FOUND` on three hashed chunks). The `--post` re-run
completed clean: `✓ post-processing complete in 493.5s`, `EXIT=0`, and the
cross-language phase recorded its own outcome
`{"outcome":"ok","reason":null,"totalFlagged":0}`. So bettercap's zero is a
**measurement**, not a failure — this is the one repo where the phase ran to
completion and still produced nothing.

| metric | value |
|---|---|
| files | 1,985 |
| symbols | 54,799 |
| relationships | 92,665 |
| resolved (`target_symbol_id` bound) | 17,784 (19.2%) |
| **edges with endpoints in different language families** | **0** |
| **`is_cross_language = 1`** | **0** |
| `bridge_mechanism` distribution | `{}` — no mechanism ever fired |
| flagged-without-mechanism / mechanism-without-flag | 0 / 0 (invariant holds) |

Languages (files): xml 1526, go 384, css 26, scss 18, javascript 10, yaml 9,
markdown 4, python 1, objective-c 1, make 1, json 1, html 1.

### Cross-language edges by language pair and mechanism

**None exist.** bb's family predicate selects zero rows. Verified independently:

```sql
SELECT COUNT(*) FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file  sf ON sf.id = ss.file_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file  tf ON tf.id = ts.file_id
 WHERE lower(sf.language) <> lower(tf.language);   -- => 0
```

### Precision on the hand-checked sample

**Not computable — the denominator is zero.** A precision figure needs a non-empty
sample. Reporting "100% precision" here would be the flattering distortion this
lane exists to avoid. The honest statement: **there is nothing to be right or
wrong about.**

Note this is *not* the failure mode the campaign predicted. The predicted failure
was *fake* edges (bash builtins bound to TS symbols, the literal string "Number"
bound to TS `Number`, build artefacts). On bettercap bb produced **no** edges of
that class either — the older name-collision stamp is genuinely gone. The defect
is now the opposite one: an empty population, not a garbage one.

### Recall against hand-picked known hand-offs

bettercap's real Go↔JS hand-offs are runtime plugin loads that no static index can
see — `plugin.Load(path)` at `modules/http_proxy/http_proxy_script.go:26` feeding
`plug.Call("onLoad")` at :64, and `//go:embed ui` at `modules/ui/ui.go:15` feeding
`modules/ui/ui/main.js`. Those are legitimately invisible and are **not** counted
against bb.

The hand-offs that *should* be found are the in-repo **Go package imports** — a
stated, stored dependency. `main.go` imports:

```
core     -> github.com/bettercap/bettercap/v2/core      (is_external=0)
log      -> github.com/bettercap/bettercap/v2/log       (is_external=0)
modules  -> github.com/bettercap/bettercap/v2/modules   (is_external=0)
session  -> github.com/bettercap/bettercap/v2/session   (is_external=0)
```

| recall measurement | value |
|---|---|
| in-repo import rows (`is_external=0`) | 345 |
| of which `resolved_symbol_id` set | **0 (0%)** |
| distinct in-repo module paths imported | 49 |
| of those that name a real directory of `.go` files | **49 of 49** |
| of those that resolved | **0 of 49** |

Every one of the 49 module paths is a *genuine, unambiguous, in-repo* hand-off —
`.../v2/session` maps to a directory holding 28 `.go` files, `.../v2/modules` to
228. `github.com/bettercap/bettercap/v2/session` → `session/*.go` is exactly the
kind of stated dependency a cross-language feature is sold on. The index binds
none of them. **Recall on hand-picked, provably-resolvable in-repo hand-offs:
0 of 49 (0%).**

Go itself resolves: **8,380** cross-file `go → go` edges exist. So the failure is
specific to *cross-language* binding, not to Go resolution in general.

---

## 2. dotnet/aspnetcore — INCOMPLETE ⚠️

```
cd /home/ishaq2321/aspnetcore
BB_DATA_DIR=/tmp/xl-aspnetcore bb index --no-setup
```

**This run did not finish.** It reached 75% (8,914 of 11,875 files, 27m18s) then
the worker pool failed (`worker IPC error — write EPIPE`, worker retired, batch
requeued) and the process was killed. There is **no** `last_cross_language_phase`
row and **no** `brain_index_status` row — the derived phases never ran. The numbers
below describe the parsed prefix only.

| metric | value (prefix only) |
|---|---|
| files | 9,335 of 11,875 (78.6%) |
| symbols | 133,510 |
| relationships | 847,056 |
| resolved | 11,101 (1.3%) |
| **edges with endpoints in different languages** | **0** |
| `is_cross_language = 1` | 0 |
| imports total / in-repo / resolved | 29,335 / 6 / **0** |
| `last_cross_language_phase` | **absent** — phase never ran |

Languages: csharp 8456, json 242, markdown 177, yaml 127, bash 91, html 73,
powershell 71, xml 41, protobuf 23, javascript 21, css 10, typescript 1, fsharp 1.

Because the run never reached post-processing, **aspnetcore's 0 is "not computed",
not "none exist"** — and I say so rather than folding it into a verdict. What it
*does* show is that `resolveRelationships()` bound only 1.3% of edges (and 0 of
29,335 imports), so the input to any bridge arm is empty regardless of mechanism.

I could **not** reproduce the "941 cross-language edges" figure quoted in the
comments at `cross-language-evidence.ts:494-510`, nor the "36,152 of 37,652 bare
basenames" figure, against this index — the run died before reaching the C/C++
files. Those two numbers are **unverified by me** and are reported as the source's
claim, not my measurement.

---

## 3. Android NDK — PARTIAL (resolution complete, phase never recorded) ⚠️

```
cd /home/ishaq2321/Android/Sdk/ndk/28.2.13676358
BB_DATA_DIR=/tmp/xl-android bb index --no-setup
BB_DATA_DIR=/tmp/xl-android bb index --resume      # after a SIGTERM
```

I indexed the **NDK root subtree, not all of `/home/ishaq2321/Android`** — that
directory is 6.6 GB and 29,707 files of mostly shipped artefacts
(`Sdk/sources/android-35` is 15,138 Java files against only 4 C++), so the NDK is
the genuinely polyglot part. Fully declared, not hidden.

The index is marked **`partial`**: 3 of 5,660 files hit `stall-too-short` worker
timeouts (`arm_mve.h`, `arm_sve.h`, `vulkan_core.h` — each a multi-MB generated
header). Everything else parsed. The **binding gates withdrew 56,621
name-coincidence bindings**, which is the collision-suppression working correctly.

| metric | value |
|---|---|
| files | 5,657 of 5,660 (3 timeouts, `status = partial`) |
| symbols | 283,280 |
| relationships | 638,856 |
| resolved (`target_symbol_id` bound) | 50,318 (7.9%) |
| **edges with endpoints in different languages** | **1,627** |
| **`is_cross_language = 1`** | **0** |
| `bridge_mechanism` distribution | `{}` — no mechanism ever fired |
| imports total / in-repo / resolved | 28,539 / 6,450 / **0** |
| `last_cross_language_phase` | **absent** — the phase never recorded an outcome |

Languages: c 2119, cpp 1968, python 1455, json 29, markdown 23, bash 12, make 10,
javascript 7, css 6, csharp 4, lua 4, protobuf 4, xml 4, html 2, java 2, toml 2,
objective-c 1.

### Cross-language edges by language pair and mechanism

Unlike the other two repos, **Android has a real population** — and it is exactly
one pair:

| source_lang | target_lang | relationship_type | edges | flagged `is_cross_language=1` |
|---|---|---|---|---|
| cpp | c | calls | **1,627** | **0** |

Every other pair is 0, including all `java → c/cpp` (0) despite a 2,119-vs-1,968
C/C++ corpus sitting beside 1,455 Python files. So even where a population exists,
bb marks none of it.

### Precision on the hand-checked sample — 10 of 10 are GENUINE

This is the only place in the campaign where bb's index contains real
cross-language edges, so I read **both endpoints' source lines** for 10 distinct
rows (`queries.sql` #16). **10/10 genuine — and all 10 unmarked.**

All ten are `assert(...)` call sites in `.cpp` bound to the `assert` macro in the
LLVM sysroot's `assert.h:52`, which is `# define assert(e) __assert_no_op`:

| # | source call site | source line | bound target |
|---|---|---|---|
| 1 | `.../opt/inst_buff_addr_check_pass.cpp:25` | `assert(` | `assert` @ `assert.h:52` |
| 2 | `.../opt/desc_sroa_util.cpp:25` | `assert(type->opcode() == SpvOpTypeArray && "type must be array");` | same |
| 3 | `.../fuzz/transformation_propagate_instruction_up.cpp:26` | `assert(phi_inst.opcode() == SpvOpPhi && "\|phi_inst\| is not an OpPhi");` | same |
| 4 | `.../opt/value_number_table.cpp:26` | `assert(inst->result_id() != 0 &&` | same |
| 5 | `.../reduce/merge_blocks_reduction_opportunity.cpp:26` | `assert(block->terminator()->opcode() == SpvOpBranch);` | same |
| 6 | `.../reduce/remove_block_reduction_opportunity.cpp:26` | `assert(block_->begin() != block_->end() &&` | same |
| 7 | `.../reduce/operand_to_const_reduction_opportunity_finder.cpp:27` | `assert(result.empty());` | same |
| 8 | `.../opt/constants.cpp:27` | `assert(type()->AsFloat() != nullptr && type()->AsFloat()->width() == 32);` | same |
| 9 | `.../reduce/reduction_opportunity_finder.cpp:28` | `assert((!target_function \|\| !result.empty()) &&` | same |
| 10 | `.../fuzz/transformation_move_instruction_down.cpp:29` | `assert(op_ext_inst.opcode() == SpvOpExtInst && "Wrong opcode");` | same |

I verified these are **not** direct includes:
`operand_to_const_reduction_opportunity_finder.cpp` includes only its own header,
`opt/instruction.h` and `reduce/change_operand_reduction_opportunity.h` — the
chain runs through `vecmath.h` / `gtest-param-util.h` to reach `assert.h`
transitively. That is precisely the case `include-chain` exists for.

The stored row already knows it: its metadata reads `"bindingBasis": "include-graph"`,
`"macroBindingBasis": "include-graph:first-in-preprocessor-order"`,
`"evidenceClass": "usage_contextual"` — yet `is_cross_language = 0` and
`bridge_mechanism = NULL`.

**So the chain resolution works and the flag is still not written.** Precision on
the population is 100% (10/10 genuine); recall of the *feature* on that same
population is **0 of 1,627**.

Two further observations, stated plainly:

- **1,567 of the 1,627 edges target one symbol** (`assert`). The population is
  real but **narrow** — a C macro used from C++, not an application-level API
  boundary.
- The 13 distinct targets are `assert`, `isnan`, `isinf`, `isfinite`, `signbit`,
  and 8 `SPV_*` constants. That is a libc/macro surface, not the "a TS client calls
  a C# endpoint" hand-off the feature is sold on. **No java↔C/C++ or python↔C edge
  exists in this corpus at all**, so the richest polyglot relationship available
  here is still a macro expansion.

---

## 4. VERDICT

**ABSENT.** Not partial — absent.

Across 1,578,577 stored edges in three real polyglot repositories, bb writes
`is_cross_language = 1` on **0** and `bridge_mechanism` on **0**. It finds **0**
cross-language edges in bettercap and in the aspnetcore prefix, and it finds
**1,627 real ones in Android NDK and marks none of them**. On the hand-picked,
provably-resolvable in-repo hand-offs, recall is **0 of 49**.

Only bettercap is a finished run, and it is the strongest evidence available: the
cross-language phase recorded `outcome: ok` and `totalFlagged: 0` over 92,665
edges. A zero produced by a *successful* run is the finding, not a compute failure.
aspnetcore and Android never recorded the phase at all, and I have not counted
their zeros as evidence of absence.

### What is actually broken — two independent layers

The verdict rests on two separate defects, and both must be fixed before this
feature produces a single correct edge:

1. **Binding layer (upstream).** Cross-language edges can only exist if both
   endpoints are first bound as symbols, and binding fails at the source:
   `resolveSpecifierCandidates()` builds candidates only as
   `dir-of-importer + specifier`. In bettercap, of **2,057** import specifiers,
   **0** are relative, 1,045 are module paths and 1,012 are bare basenames —
   i.e. **every single specifier is in a shape the resolver cannot bind.** Go
   resolves 0 of 345 in-repo imports; aspnetcore 0 of 29,335; Android 0 of 28,539.
2. **Marking layer (downstream).** Even where resolution *succeeds* and the store
   holds a genuine cross-language edge — the 1,627 `cpp → c` rows with
   `bindingBasis: "include-graph"` — no code writes the flag. The phase's own
   write is reachable but the four declared bridges have no call site, so the only
   two arms that could fire (`import-path`, `include-chain`) are being asked to
   mark rows that the first defect already prevented from existing… except in the
   Android case, where they *do* exist and still go unmarked.

**The single biggest reason: binding.** No amount of bridge-mechanism work produces
an edge until module-path and include-path resolution binds a cross-language
target. Android proves this ordering: resolution already produced 1,627 genuine
cross-language edges there, and the marking layer still wrote zero — so fixing
marking alone would convert that population, but nothing else.

---

## WHY CROSS-LANGUAGE IS EMPTY — the four causes, ranked

**1. `resolveSpecifierCandidates()` prefixes the importer's directory, so
module-path imports can never bind.** The resolver only ever produces
`dir-of-importer + specifier` candidates — correct for relative specifiers
(`./x`, `../x`), structurally incapable of matching a bare module path. Go writes
`github.com/bettercap/bettercap/v2/session`; the resolver looks for
`<dir>/github.com/bettercap/...` and finds nothing. Measured: **1,991 Go imports,
0 resolved**; 49 distinct in-repo module paths, 49 naming real directories of
`.go` files, **0 resolved**. Same rule strands Python (`typing`, `sys`, `os`) and
C# (`Microsoft.AspNetCore.Http`, `System.Linq`).

This is a census, not a sample (`queries.sql` #12) — bettercap's **2,057** import
specifiers by shape:

| specifier shape | count | can the resolver match it? |
|---|---|---|
| relative (`./x`, `../x`) | **0** | yes — the only shape it supports |
| module path (`net/http`, `github.com/...`) | 1,045 | no |
| bare basename (`fmt`, `typing`) | 1,012 | no |

**Every specifier in the corpus is in a shape the resolver cannot bind.** The
resolver supports exactly one shape; real polyglot code uses the other two 100%
of the time. Go, Python and C# all express dependencies as module paths; C/C++ as
bare basenames. Only JS/TS-style relative imports work — precisely why bb's own
95%-TS repo was the only place this ever appeared to function.

**2. C/C++ bare-basename includes cannot bind because no include path is stored.**
`#include "dbgutil.h"` is a basename whose real location comes from the compiler's
`-I` flags, which the index does not record. On the Android NDK corpus there are
**15,355 C/C++ import rows, of which 5,552 (36%) are bare basenames with no `/`**.
The code acknowledges this and papers over it with a "declared exactly once"
basename rule for the include *chain* — and that fallback is the only thing
standing between this population and nothing. (The "36,152 of 37,652" figure for
aspnetcore is quoted in `cross-language-evidence.ts:494-510`; **I could not verify
it** — that run died before reaching the C/C++ files.)

**3. The four declared bridges have no marking call site.** `ffi`, `subprocess`,
`http-contract` and `generated-code` are in the closed vocabulary and are read by
the marking SQL (`json_extract(metadata,'$.ffi')`, `metadata.generatedFrom`,
`metadata.bridgeMechanism`), but **nothing in `src/` writes those keys onto a
relationship row**. The only writer of `ffi: 1` is
`real-julia-analyzer.ts:1464` (Julia `ccall`); the only `generatedFrom` hit is
`real-elixir-analyzer.ts:3208` writing `generatedFromArity` — a *different key*, so
even that misses. Only `import-path` and `include-chain` can ever fire, which
matches the code exactly. The xl-bridges lane is implementing these now.

**4. bb's own repository cannot demonstrate the feature at all.** At 95%
TS/JS/MD/JSON it has almost no real language boundary; its 763 differing-language
edges are artefacts (74 bash→TS shell builtins, 266 TS→markdown bound to the string
"Number", 232 TS→JS build output). Any claim validated only against bb's own index
is measuring build noise.

---

## Reproducing

```sh
python3 validation/cross-language/analyze.py bettercap /tmp/xl-bettercap/projects/*/brain.db
python3 validation/cross-language/analyze.py aspnetcore /tmp/xl-aspnetcore/projects/*/brain.db
python3 validation/cross-language/analyze.py android   /tmp/xl-android/projects/*/brain.db
```

`analyze.py` opens each DB read-only and reproduces bb's own language-family
predicate verbatim from `cross-language-evidence.ts:708-709`, so the population it
counts is the same one the product's phase is supposed to mark.

```
cd /home/ishaq2321/mcp/backbencher-brain
BB_DATA_DIR=/tmp/xl-bettercap bb stats --json
```

Raw SQL: [`queries.sql`](./queries.sql) — 16 statements, all `?mode=ro`.
Per-repo raw output: `raw-bettercap.json`.
