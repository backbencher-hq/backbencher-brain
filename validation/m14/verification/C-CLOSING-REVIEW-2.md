# C lane — the closing review, second pass

**Date:** the closing commit of this pass. **Lane:** `c` (`src/ast/real-c-analyzer.ts`,
`docs/analyzers/c.md`, `script/m14/*` C instruments). **Question this pass answers:** with every
gate green on a 40-file slice, does anything change when the SAME gates run over the whole
population? It does — six defects and two instrument defects, each below with the command that
produces its number.

The rule applied throughout: a gate whose measurement can only be taken on a slice is a gate that
has never seen the corpus it claims to describe.

---

## 1. Raising the population found six defects

Each entry: the shape, the measurement, the fix, and the thing that keeps it fixed.

### #1007 — 106 `#define` directives carried no macro symbol, and the CAUSE was the grammar, not the walk (CORRECTED)

`static const struct cfunction function_list[] = { … #define BINOP(name) CFUNC(…) … }` is legal C
(directives are line-based). **Measured:** `verify-c-lane.ts --corpus <sqlite> --max-files 100000`
counted **106** `#define` text lines with no macro symbol over 354 files (the 40-file slice read 5,
which is why the slice never showed it).

**THIS PASS GOT THE DIAGNOSIS WRONG AND THE CORRECTION IS RECORDED IN PLACE.** It shipped an additive
whole-tree sweep on the theory that the `visit()` walk never reaches such a directive. The directive
is not a `preproc_def` node at all: the pinned wasm recovers the line as an `ERROR`
(`58:0 ERROR "#define BINOP(name)"`), so nothing can be extracted from the parse and minting a symbol
from the raw text was refused two waves earlier for a reason that has not changed (a `#define` inside
a `/* */` block reads identically, and that class is unmeasured). The sweep was therefore **inert**:
with it disabled, P13a still read 0, because the walk already reaches every directive NODE the
grammar produces — including one written inside a struct body, which is now pinned as a CONTROL by
`c/directive-and-macro-name-in-hard-regions-1007`. Inert code that no probe can fail on is not
evidence, so it was **deleted** (commit `0e3c4c9e2`). What survives is the measurement and the split
of P13 into a ZERO gate on directive NODES (P13a: 0 over 416 / 131 / 809 files) and a RATE-scored
grammar residual (P13b: 114/416, 10/131, 45/809).

### #1008 — the macro's NAME is a node inside the ERROR, not text to be re-read

`#define C991_S_empty_m {/* … */ .flags=0U}` parses as
`preproc_def( #define, ERROR( C991_S_empty_m … ), identifier flags, preproc_arg( … ) )`. The `name`
FIELD is `flags` — a token from the replacement list — and the shape used to REFUSE the name (#991)
rather than publish a fabricated one. That refusal cost a real symbol.

**Fix:** the directive's grammar is unambiguous; the macro name is the FIRST identifier after
`#define`, which is the earliest identifier beginning before the bogus name field. It is taken from
the PARSE (a node), never from the text — so #991's fabrication stays refused (`flags` is still never
published) while the true name is.

**Measured:** 1 directive of this shape in the whole sqlite population, 0 in jq and redis.

### #1009 / #1012 — the `#else` arm of a struct or a union was never walked

`#ifdef A … #elif B … #else … #endif` NESTS in the pinned grammar (`#ifdef > #elif > #else`), so the
struct walker's one-level descent reached the `#elif` arm and dropped the `#else` arm; the union
walker did not descend at all.

**Measured:** `jemalloc/test/include/test/mtx.h:8-16` — `mtx_t` published 2 of its 3 `lock` members
and the missing one was `pthread_mutex_t lock`, i.e. the POSIX arm, the one this box compiles;
`redis/deps/lua/src/lua_bit.c:47-54` — `BitNum.n` published, `BitNum.b` absent. The differential's
`contains` truth named the second row.

**Fix:** one recursive arm walk, used by both extractors.

**Kept fixed by:** `c-oracle-verify.ts` `contains` — **4,654 / 4,654 (sqlite), 404 / 404 (jq),
1,974 / 1,974 (redis)**, MISSING 0, UNEXPLAINED 0.

### #1010 — an arm member was published UNCONDITIONAL, and a legal name match was convicted

Two payload facts were missing: a member inside a preprocessor arm carried the STRUCT's conditional
state instead of its own, and a `contains` edge said nothing about what kind of member it named.

**Consequences measured:** P8 convicted `mtx_t.lock` (two members, one name, "unconditional" — not
legal C in any compilation); P12 convicted `redis/src/redis-cli.c:10761-10766`,
`typedef struct size_dist { … size_dist_entry *size_dist; } size_dist;` — a member legally sharing
its container's name, which C permits (tags and members are different namespaces).

**Fix:** `isConditional: <struct state> || isInsidePreprocessorArm(field)` on the member, and
`metadata: { memberKind, isConditional? }` on the `contains` edge. P12 now convicts only a target that
IS a container kind (or one that cannot say what its member is).

**Measured:** P8 at redis's whole population: 6 rows → 0, all six now explained by arm membership
except the five macro-composed ones in §2.

### #1013 — the oracle could not model a macro redefinition, and said so as a defect

`overrides` is derived by TWO walkers (the analyzer's and `script/m14/oracles/c-truth.ts`). They agree
on function redefinitions and diverge on one macro chain: `libcmpp.c` defines `A` at 3538, `#undef`s
it at 3546, defines it again at 5387 — **inside an initializer list, where the pinned grammar emits no
`preproc_def` node** — and defines it a third time at 11609. The analyzer's row is true at the ontology
level (the name has two lives) and names the last VISIBLE definition; the oracle has no macro model.

**Fix:** the differential ADMITS macro-redefinition rows with a count instead of calling them
unexplained: sqlite `overrides truth 54 · covered 54 · MISSING 0 · UNEXPLAINED 0 · ADMITTED 1`,
jq the same shape (`24/24`), redis `83/83` with 0 admitted.

---

## 2. The one class left open, named and counted

**A macro-composed function name.** `TEST_BEGIN(test_x) { … }` parses as a function DEFINITION named
`TEST_BEGIN` whose "parameter" is the macro's argument, so two of them in one file are ONE name and
every function-local type they declare collides under it. The real name exists only after expansion
(C-D2 refuses that). Measured: **5 rows over 3 files** at redis's whole population, all through
`jemalloc/test/include/test/test.h:544`.

Exempted BY NAME in P8 (the owner is a declared macro name) and **printed on every run**:

```
P8 EXEMPTED (C-D28): 5 repeated member names whose OWNER is a macro-composed function name …
```

Spec: `script/m14/spec/c-completeness.json#C-D28`.

---

## 3. Two gate instruments repaired again

* **P13** was a COUNT floor recorded on a 40-file slice, so scoring a 354-file slice against it failed
  for arithmetic reasons (5 → 114, nothing regressed). It is now **P13a** (ZERO gate over directive
  NODES) plus **P13b** (a RATE floor, `measured/files` vs `count/files × 1.25`, slice-size
  independent). Floors recorded per corpus at the whole population: sqlite 114/416, jq 10/131,
  redis 45/809.
* **PART 3's cost check** failed once on jq when three gates ran back to back (1.0x) and passed twice
  alone (1.4x). A timing reading under load is not a verdict: it now re-measures once and fails only
  if both readings agree.
* **P12** was narrowed to what it can prove — see §1 #1010.

---

## 4. State at the closing commit

| check | command | reading |
| --- | --- | --- |
| fixtures | `bun run script/m14/run-fixtures.ts --lang c` | **63/63** |
| lane gate, sqlite | `verify-c-lane.ts --corpus <sqlite> --max-files 100000` | **PASSED** · 59/59 mutants · 0 violations · P13a 0 · P13b 114/417 |
| lane gate, jq | same, `<jq>` | **PASSED** · 59/59 · 0 · P13a 0 · P13b 10/132 |
| lane gate, redis | same, `<redis>` | **PASSED** · 59/59 · 0 · P13a 0 · P13b 45/810 · P8 EXEMPTED 5 (C-D28) |
| resolution census, sqlite 120 `.c` | `c-resolution-census.ts --repo=sqlite --cap=120` | 60,581 edges · 41,255 resolved = **68.10% of edges** (68.80% of judged) · 10,984 ambiguous · 3,504 unresolved · extOK 4,199 · extFAIL 20 · path 619 |
| resolution census, jq 45 `.c` | `--repo=jq --cap=45` | 14,448 · 8,610 = **59.59% of edges** (61.06% of judged) · 4,219 · 229 · 1,033 · 10 · 347 |
| resolution census, redis 120 `.c` | `--repo=redis --cap=120` | 21,872 · 14,540 = **66.48% of edges** (68.32% of judged) · 3,827 · 1,295 · 1,618 · 3 · 589 |
| whole population | `c-emission-census.ts --cap=0` | 5,002/5,002 parsed · 0 failures · control PASS · calls 353,369 · uses 162,229 · references 106,614 · contains 15,244 · imports 9,381 · part_of 8,315 · overrides 862 · instantiates 182 · exports 146 |
| oracle, contains | `c-oracle-verify.ts --repo <each>` | 4,654/4,654 · 404/404 · 1,974/1,974, MISSING 0 |
| oracle, overrides | same | 54/54 · 23/23 · 83/83, UNEXPLAINED 0, ADMITTED 1+1 macro rows |
| oracle, exports | same | 66/72 (sqlite) · 6/24 (redis) MISSING — the marker-class symbol gap already ruled in §"exports" of the doc: a prototype whose return type is a marker macro mints no function symbol |
| applicability | `c-applicable-set.ts --json` | `ok: true`, findings [] |
| citations | `c-citation-probe.ts` | **PASSED** |

## 5. Reconciliation with the parallel C session (same lane, two agents)

The second closing pass ran in two sessions against one lane. Where the two disagreed, the resolution
is recorded here rather than averaged:

| point | resolution |
| --- | --- |
| #1007's sweep | **Theirs.** It was measured INERT and deleted: `#define` inside an initializer list is an `ERROR`, not a `preproc_def`, and P13a still read 0 with the sweep disabled. The measurement and the deletion stand; the diagnosis in this page's §1 is corrected above, and the struct-body directive is pinned as a CONTROL (`c/directive-and-macro-name-in-hard-regions-1007`). |
| the anonymous-aggregate declarator naming | **Theirs is the number.** It is `#1011` with a mutant (`c-lane/1011-anonymous-aggregate-placeholder`) and a fixture; this page's macro-redefinition admission was renumbered `#1013` so one number names one defect. |
| the P8 macro-composed-name exemption | **Theirs is stronger.** Exempting by "the owner's name is a macro symbol IN THIS FILE" finds nothing when the macro lives in another header; the payload now states `macroComposedName` on the function symbol and the gate reads that. |
| the closing census artifacts | Both sets measured the same run; the uncited duplicates (`resolution-census-{sqlite,jq,redis}.json`) were removed and the doc cites `c-resolution-census-*-closing.json`. |
| the resolution RATE | Two denominators were in circulation. Both are now printed everywhere: **68.10% of edges** (derivable from the table) and **68.80% of judged** (what the instrument prints). |
| the union half of the arm walk | **Still this pass's**, and it had NO gate: added as `c-lane/1012-union-arm-members` + `c/union-arm-members-1012`, whose pinned row is the nested `#else` arm. Mutants 58 → **59**, fixtures 62 → **63**. |

**What this pass did NOT measure:** the `curl` / `libgit2` corpora are absent on this box
(`NOT RE-MEASURED`), and `instantiates` remains a consistency check rather than semantic truth (the
shared differential declares it truthless).
