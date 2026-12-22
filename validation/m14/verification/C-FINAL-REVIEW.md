# C lane — final review (2026-11-27)

**What this page is.** The deepest review of `src/ast/real-c-analyzer.ts` before the last wave of
work: what the lane measures today, which defects are live, which decisions are still open, and
what the closing work is. Every number below was produced **at this commit** on this box, by the
command printed beside it. Where a number contradicts `docs/analyzers/c.md`, the doc is stale and
this page is the measurement.

- Analyzer at review: `src/ast/real-c-analyzer.ts` — 9,096 lines, no regex literals
- Repo HEAD at review: `109c7e1a7`
- Corpus available here: `jq`, `redis`, `sqlite`, `zig` under `~/bb_tests/repositories`
  (`curl`, `libgit2` are absent — every number that needs them is marked NOT RE-MEASURED)

---

## 1. What passes today

| gate | command | result |
| --- | --- | --- |
| fixtures | `bun run script/m14/run-fixtures.ts --lang c` | **53 pass / 0 fail** |
| typecheck (source) | `npx tsc --noEmit -p tsconfig.json` | **clean** |
| typecheck (scripts) | `npx tsc --noEmit -p tsconfig.scripts.json` | **RED — 2 errors, both in this lane** (`script/m14/c-k1-loss-probe.ts:12-13` imports `"<corpus-root>/mcp/backbencher-brain/src/ast/engine"`, a specifier that cannot resolve) |
| grammar pin | `wasm/tree-sitter-c.wasm` `f9a2d771`, 128 named types | unchanged, not re-derived this pass |
| lane gate | `verify-c-lane.ts --corpus sqlite --max-files 120` | **C LANE GATE FAILED** — 44/48 live mutants caught, **3 anchor ERRORs**, **1 skipped mutant (missing fixture)**, **2 property violations**, measured cost SKIPPED |

The lane gate's three ERRORs and one skip, in its own words:

```
ERROR    c/m59-callsite-line                       (revert failed: the revert changed nothing -- its anchor moved)
ERROR    c/exports-name-is-the-macro-argument      (revert failed: #963 anchor not found …)
ERROR    c-lane/989-exports-marker-from-replacement-list (revert failed: #989 exports anchor not found or not unique)
SKIPPED  c-lane/992-export-attribute-marker        (fixture exports-visibility-attribute-992.c not found)
```

The two property violations:

```
VIOLATION P6-named-symbol: jimsh0.c — placeholder name on kind=property   (jimsh0's real member `unknown`)
VIOLATION P8-conditional-member-redeclaration: contains-guarded-enumerators-994.c —
           gethex_params.emin emitted 2x and 2 of them are UNCONDITIONAL
```

Both are **gate defects, not analyzer defects**: P6 cannot tell a placeholder from a name the
SOURCE chose, and P8's implementation cannot see preprocessor ARMS while its own documented
statement is "a repeat requires conditional compilation" (the #994 fixture is exactly that).

## 2. The resolution number the lane has never measured

`docs/analyzers/c.md` reports resolution per-file-key-space only (`calls` 31.9%, `uses` 61.7%).
Production indexes headers with this analyzer (`pool-worker.ts` routes `.h` by extension), so the
key space that matters is `.c` **+** `.h`. Both are measured here.

**2a. Gate invocation (key space = `.c` only; edges and key space share one population):**

```
BB_CORPUS_ROOT=$HOME/bb_tests/repositories bun run script/m14/incoming-gate.ts c c 400
```

| type | edges | resolved | amb(decl) | unresolved | extOK |
| --- | --- | --- | --- | --- | --- |
| calls | 32,059 | 9,227 | 616 | 19,557 | 2,659 |
| uses | 12,754 | 7,800 | 242 | 4,712 | 0 |
| contains | 1,123 | 1,123 | 0 | 0 | 0 |
| imports | 743 | 0 | 0 | 743 | 0 |
| references | 1,591 | 1,591 | 0 | 0 | 0 |
| exports | 5 | 0 | 0 | 5 | 0 |
| overrides | 53 | 53 | 0 | 0 | 0 |
| instantiates | 19 | 19 | 0 | 0 | 0 |
| part_of | 684 | 7 | 6 | 671 | 0 |
| **TOTAL** | **49,031** | **19,820 (40.4%)** | **864** | **25,688** | **2,659** |

**2b. Production's key space (edges from `.c`, declarations from `.c`+`.h`, i.e. every header the
project ships), sqlite, 120 `.c` files against a 357-file / 19,327-name key space:**

| type | edges | resolved | unresolved | rate |
| --- | --- | --- | --- | --- |
| references | 5,553 | 5,546 | 7 | **99.87%** |
| uses | 18,487 | 18,171 | 316 | **98.29%** |
| contains | 3,029 | 3,029 | 0 | **100.00%** |
| overrides | 59 | 59 | 0 | **100.00%** |
| instantiates | 96 | 96 | 0 | **100.00%** |
| calls | 27,483 | 22,194 | 5,289 | **80.76%** |
| exports | 179 | 115 | 64 | 64.25% |
| imports | 466 | 0 | 466 | 0% (path target, by construction) |
| part_of | 153 | 0 | 153 | 0% (stem target) |
| **TOTAL** | **55,505** | **49,210** | 6,295 | **88.66%** |

**Reading of the two tables.** The 40.4% is an artifact of excluding headers from the key space:
the same analyzer, measured against the population production resolves in, is **88.66%**. Every
"unresolved" row that survives 2b is classified in §2c rather than counted twice.

**2c. The residual at 2b, by class (top targets in the probe output):**

| class | rows (sqlite, 120 files) | status |
| --- | --- | --- |
| ISO C library names (`assert` 1,646 · `memset` 427 · `printf` 257 · `strlen` 232 …) | ~3,300 | **already excused** in the gate as `extOK` (`isExternal` + `languageNamespace` citation). They appear "unresolved" only in a probe that ignores claims |
| third-party / vendored API spelled through in-file macros (`Tcl_*` 754 in `autosetup/jimsh0.c`) | ~900 | **OPEN** — the macro aliases are file-local `#define Tcl_NewStringObj Jim_NewStringObj`; the macro symbols are either unpublished or published under the alias. Measured next wave |
| members of types declared in a header this checkout does not ship (`estimatedCost` 32, `aConstraintUsage` 28 — `sqlite3.h` is generated by `make`) | ~200 | **OPEN (corpus fact)** — resolves in a real checkout; must be declared, not fixed |
| C library members from system headers (`st_mode`, `tv_sec`, `tv_usec`) | ~40 | external, by design |
| `__declspec(dllexport)` export targets | 64 | **DEFECT D3** below |
| include paths / part stems | 619 | by construction (§R1) |

## 3. Defects found, all reproducible at this commit

### D1 — a bodyless aggregate specifier publishes a DECLARATION (phantom type symbols)

```
enum  E x;     ->  a second `enum E`   symbol at the USE line, values []
union U u;     ->  a second `type U`   symbol at the USE line, memorySize 0 / align 1
union UFwd;    ->  a `type UFwd` symbol (struct Fwd; correctly publishes none)
enum  EFwd;    ->  an `enum EFwd` symbol with values [] (same inconsistency)
```

`extractEnum`/`extractUnion` push unconditionally; only the struct path tests for a body. The
doc's own contract — "Forward declarations produce NO symbol" — is false for two of the three
aggregate kinds, and the layout payload for a bodyless union (`memorySize: 0, alignment: 1`) is a
number nobody computed.

Measured scale (proxy: a bodyless enum/union symbol whose tag has a body in the same file):
sqlite 21 enums + 1 union in 250 files · jq 4 enums + 5 unions in 45 · redis 3 + 2 in 250 ·
zig 0. Small per corpus, but each row is a false declaration and a false second "declaration" in
the resolution key space (i.e. free ambiguity).

### D2 — a type declared outside the file emits **no `references` edge at all**

```
#include "other.h"
void f(OtherType *p) { size_t n = 0; (void)n; }
  ->  part_of global -> other        (and nothing else)
```

The `references` gate (`isResolvableUseTarget`) requires the type to be declared **in this file**,
so every C type that comes from a header — i.e. most of the language's type usage — is silent.
Measured over 60 sqlite `.c` files against the project's own key space:

```
type_identifier occurrences:  file-local 5,772  ·  project(cross-file) 2,560  ·  external 2,251
emitted `references` edges:   5,553
```

**This is the largest applicable-and-missing relationship in the lane** (≈ +85% on `references`),
and it is sound by C's own rules: a type name in a declaration must denote a declared type
(6.2.1 — there is no implicit type declaration), so the target exists in the translation unit even
when it is not in this file.

### D3 — an attribute-form `exports` target is text no declaration can answer

```
exports closedir -> __declspec(dllexport)     (64 of sqlite's 179 export rows)
```

The macro spelling (`JIM_EXPORT`, 112 rows) resolves; the attribute spelling does not, and cannot:
`__declspec(dllexport)` is not a name. This is the class #962/#963 ruled on — the target must be
something a consumer can resolve.

### D4 — `part_of` carries the wrong evidence tier

Every C `part_of` row carries `evidenceClass: "usage_contextual"`. The cpp lane ruled this row
**`structural`** and fixed it (`docs/analyzers/cpp.md`, M65: 360/360 rows), because the row is read
off a named grammar node and discriminated by the written form. `classifyEvidenceTier` in this
analyzer has arms for contains/exports/imports/references/instantiates and **none for part_of**.

### D5 — O1 is still live: three function-local tagged types under one owner

`sqlite/ext/wasm/libcmpp.c` declares `enum ops` three times, in three functions:

```
contains ops -> op_none @11691 / op_set / op_push / op_pop / op_heredoc
contains ops -> op_set  @11937 / op_push / op_pop
contains ops -> op_none @12082 / op_set / op_push / op_pop
```

12 `contains` edges, one owner name, three distinct C types. #961's qualification (`#961` →
`lpRandomEntries.pick`) covers ANONYMOUS function-local types only; a TAGGED local type keeps its
bare tag, which is invisible outside its block in C and therefore collides by construction.

### D6 — the lane's gate is red for reasons of its own (see §1)

### D7 — `uses`/`references` overlap (O3), unchanged

16 pairs where one `(source, target)` carries both labels (`cmpp_size_t`, `rule`, `action`),
against the documented "never both for the same pair".

### D8 — the measured-cost check's default path is another machine's

`verify-c-lane.ts:1573` defaults `C_LANE_PERF_FILE` to `<corpus-root>/...`, so the check SKIPs.
Nine more lane scripts carry `<corpus-root>/...` defaults, and `c-k1-loss-probe.ts` carries a
substituted *import specifier* that cannot resolve, which is the only thing making the repository's
scripts typecheck red.

## 4. Decisions the closing wave must make (each with its measurement)

- **R1 `imports` / `part_of`.** `imports` targets are paths and `part_of` targets are file stems;
  neither is a declaration, and cpp declares its `imports` 0% *by design* on the same evidence.
  Decide between (a) declaring the class with counts (recommended; the vocabulary contract already
  permits "the part's file or its module symbol"), and (b) the arbiter's `sourcePathClaim`, whose
  polarity is inverted (verified only where NOTHING in the project answers the string) and whose
  refutation rate on C includes must be measured before it is attached to any row.
- **R2 third-party call residual.** `Tcl_*` (754 rows in one file) are spelled through file-local
  `#define Tcl_X Jim_X` aliases. Either the alias macros become published symbols (an inventory
  question, gate property P13) or the class is declared with its count.
- **R3 attribute exports (D3).** Either refuse the unresolvable target and carry the mechanism in
  symbol metadata (`exportMechanism`/`exportAttribute`), or target the attribute as written and
  declare it unresolvable. Recommendation: refuse the target, keep the fact in metadata — the same
  trade #962/#963 made, and the same one #985 made for a phantom member beside a real one.
- **R4 placeholders (R7, 159 edges / 18 symbols) and the typedef/tag collision (253 edges, 9 files).**
  Both are open in the doc with numbers and no ruling. One decision, two shapes: a placeholder
  literal in an owner path is the fabrication class the lane already refused twice.
- **R5 the `.h` boundary.** Production indexes 15,098 headers with the C analyzer; the gate path
  content-sniffs 3,095 to cpp + 259 to objc (22.21% divergence). Every resolution figure must say
  which population produced it (§2 does).

## 5. The closing work, in order

1. **Instruments first** — `script/m14/c-resolution-census.ts`: the §2b measurement as a tracked,
   re-runnable lane instrument (edges from `.c`, key space from `.c`+`.h`, the gate's own claim
   classification imported from `incoming-rule.ts`), with the §2c residual classification. Fix
   `c-k1-loss-probe.ts` and the ten `<corpus-root>` defaults; re-green the scripts typecheck.
2. **False-symbol defects** — D1 (bodyless enum/union), D5 (tagged function-local qualification),
   D6's two property rulings. Each with a fixture that FAILS without the fix and a mutant.
3. **Missing applicable relationships** — D2 (cross-file `references`, fail-closed on an available
   project index; the wiring ask is recorded, not assumed), then R1/R2 carried to a ruling.
4. **Payload/contract correctness** — D3 (attribute export target), D4 (part_of evidence tier),
   D7 (uses/references exclusivity).
5. **Verification** — fixtures, lane gate (all 48 mutants applying, 0 property violations except
   adjudicated-and-documented ones), grammar audit, citation probe, clang `contains`,
   M12 truth drift, differential (sqlite + jq), both incoming-gate populations, `c-emission-census`.
6. **Docs** — `docs/analyzers/c.md` rewritten so every number is the one printed by a named
   command at the closing commit, every cited path exists (six cited evidence pages do not exist at
   HEAD: `validation/m14/verification/C-D7-DISPOSITION.md`, `C-DONE-CHECKLIST.md`,
   `C-WHOLE-POPULATION-EMISSION.md`, `reviews/c/{master,third,deepest,holy-c-second}-review.md`,
   `reviews/regex-policy.md`), and §2b/§2c replace the per-file-only resolution claims.

## 6. What is NOT in scope, stated so it cannot be mistaken for done

- `curl` and `libgit2` are not on this box: the `contains`-vs-clang curl figure, libgit2's 454-member
  reach and the `BIT()` member count are **not re-measured** by this pass.
- Cross-file resolution by the **store** (SQL name model) is not changed by anything here; only what
  the analyzer publishes changes.
- `PROJECT_INDEX_EXTENSIONS` (`.c`/`.h`) and a `C_DECLARATION_SPEC` are **shared-file wiring** and
  are treated as an ask, not as this lane's edit.

---

## 7. CLOSING STATE — measured after the wave (2026-11-27)

Every row is the output of the command beside it at this state.

| gate | command | result |
| --- | --- | --- |
| fixtures | `bun run script/m14/run-fixtures.ts --lang c` | **56 pass / 0 fail** (53 at review + the three new ones) |
| lane gate | `verify-c-lane.ts --corpus <sqlite> --max-files 60` | **C LANE GATE PASSED** — 51/51 live mutants caught, 6 retired with a stated reason, **0 property violations** (was: FAILED, 44/48, 3 anchor ERRORs, 1 skipped, 2 violations) |
| grammar conformance | `audit-analyzer-grammar.ts c` | **PASS — refs 69, unknown 0, unknownFields 0** |
| citation contract | `c-citation-probe.ts` | **PASSED** (3 cited; same-file, unlisted and third-party uncited) |
| lane oracle contract | `c-oracle-verify.ts --selftest` | **PASSED** — 5 cases + comparator control |
| M12 truth drift | `tmp/c-audit/m12-truth-drift.ts` | 92 facts → 85 still-produced, 4 produced-under-another-type, 3 not-produced (all three are the truth's stale `references` spelling for an include the analyzer publishes as `imports`/`part_of`) |
| differential, sqlite 40 | `differential.ts --lang c --repo sqlite --sample 40` | MISSING 69 / unexplained 504 · every MISSING row is `imports`-labelled on a QUOTED include; 492 of the 504 unexplained are `references` (D2, oracle-blind) |
| differential, jq 40 | `… --repo jq --sample 40` | MISSING 135 / unexplained 215 — the same two classes |
| scripts typecheck | `npx tsc --noEmit -p tsconfig.scripts.json` | **clean** (was RED, solely on this lane's `c-k1-loss-probe.ts`) |
| source typecheck | `npx tsc --noEmit -p tsconfig.json` | clean |

### 7a. Resolution in production's key space (the instrument added by this wave)

`script/m14/c-resolution-census.ts` — edges from `.c`, declarations from `.c` **+** `.h`, the gate's
claim precedence imported by rule (namespace claims are list-verified, not key-space-verified), and a
six-check control that must fire.

| repo (cap) | edge files | key space | edges | resolved | ambiguous | unresolved | extOK | extFAIL | path |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| sqlite (60) | 60 | 357 files / 19,331 names | 35,635 | **24,742 (70.11%)** | 6,516 | 1,772 | 2,242 | 20 | 343 |
| jq (45) | 45 | 77 / 2,690 | 14,722 | **8,684 (60.41%)** | 4,394 | 295 | 992 | 10 | 347 |
| redis (60) | 60 | 788 / 22,437 | 13,975 | **8,949 (65.89%)** | 2,876 | 663 | 1,092 | 2 | 393 |

Ambiguity split (same instrument): jq 4,299 same-kind / 95 cross-kind · sqlite 2,365 / 4,151 ·
redis 2,530 / 346. A same-kind repeat is a prototype beside its definition — one entity, two
declaration ROWS; a cross-kind repeat is `sqlite3_free` the function beside `sqlite3_free` the macro
in `sqliteext.h`. Both are C, neither is an analyzer defect.

### 7b. What each fix moved (sqlite, 120-file stride, same instrument)

| state | references | uses | contains | exports |
| --- | --- | --- | --- | --- |
| at review (HEAD) | 5,553 | 18,486 | 3,029 | 115 |
| after D1+D5+D7-narrowing | 5,553 | 18,308 (−178 type-only `uses`) | 3,029 | 115 |
| after D2 (cross-file references) | **10,943** (+5,390) | 18,308 | 3,029 | 115 |

`contains`, `exports`, `overrides` and `instantiates` did not move: the fixes remove phantom
declarations and wrong owners, not edges — which is why the census alone could never have found them.

### 7c. Ruled classes, with their counts (not defects, and not silent)

1. **`imports` / `part_of`** — targets are a written include path and a file stem. No key space can
   answer them; cpp declares the same class 0%-by-design. Counted in their own column (`path`), never
   folded into `unresolved`.
2. **Attribute-form `exports`** — target `__declspec(dllexport)` is the marker AS WRITTEN (#963's rule)
   with no declaration behind it: 64 of sqlite's 179 export rows. Kept rather than deleted, because
   removing a true export fact to raise a resolution rate is the trade this lane refuses; the R3
   alternative (metadata-only) is recorded in §4 and not taken.
3. **`extFAIL` 20** — one `localtime` (the project declares its own) and 19 `strerror` refuted by a
   struct MEMBER named `strerror` in `jimsh0.c`: the arbiter counts declarations by name across kinds.
4. **Ambiguity** — see 7a. Structural.
5. **The `Tcl_*` call residual** (≈900 rows in `jimsh0.c`) — spelled through file-local
   `#define Tcl_X Jim_X` aliases whose macro symbols the inventory does not mint. Next wave's item,
   measured now so it is not rediscovered.

### 7d. Gate repairs made to the gate itself (each was convicting correct behaviour)

- **P6** tested a placeholder literal against MEMBER kinds, so jimsh's real `Jim_Obj *unknown;`
  member failed it on every run. The placeholder test now excludes member kinds — a member's name
  always comes from a declarator.
- **P8** was right and the PAYLOAD was wrong: `#994` made preprocessor arms reachable but
  `isConditional` was still read from the walk's state at the enum node, so the `#else` copy of `emin`
  arrived UNCONDITIONAL. The enumerator now carries its own arm conditionality.
- **Six mutants' anchors** had drifted from the source (three were already ERRORing before this wave).
  All six now apply, and the one whose fixture has never existed in the tree
  (`c-lane/992-export-attribute-marker`) is RETIRED with a reason naming the two fixtures that pin the
  same behaviour, rather than reported as a silent SKIP.
- **`verify-c-lane.ts`'s measured-cost default** pointed at another machine's home, so the check
  SKIPPED on every other box. It now resolves from `BB_CORPUS_ROOT` and names the path it looked for.

---

## 8. SECOND WAVE, same closing (2026-11-27, after `9d900113d`)

§7 records the state at `9d900113d`. The audit that followed it found six more defects and two
gate instruments convicting correct behaviour; every number below is measured at this tree.

### 8a. What was added to the analyzer, and how it was found

The method was an **A/B of the pre-wave analyzer against the working tree, per file, over edge sets**
(`git show 109c7e1a7:src/ast/real-c-analyzer.ts` beside the tree). It is the only thing that catches
over-correction, and it did:

| change | why it was made | measured |
| --- | --- | --- |
| a DEFINITION's own tag is not a reference | D2 multiplied a self-reference at every definition line | removed: sqlite 125, jq 51, redis 18 — all at the line that DECLARES the type; controls kept (bodyless specifier = use, self-use inside the body = reference, plain typedef's alias name = reference) |
| block scopes stripped from type names | published names contained the manager's GENERATED block segment (`fts3_near_match_cmd.block_4798.NM_enum`, `aio_cmd_gets.block_68904`) — a segment that names no symbol, which the vocabulary contract forbids | sqlite 8 / jq 1 / redis 0 → 0 / 0 / 0; duplicate type symbols fell too (jq 44 → 19, sqlite 9 → 7, redis 3 → 1) |
| a struct FIELD is not "type evidence" | the CGD33 narrowing counted `kind: property` as a type, so a macro argument naming a member (`UNHOOK(auth)`) was suppressed as "a type with no value symbol" | restored 169 real `uses` rows on 60 sqlite files that the first draft had removed (found by the A/B, not by a fixture) |
| the ISO claim reaches TYPES | `ISO_C_LIBRARY_NAMES` is the CALL list, so a type could never be claimed: `va_list` ×72 unresolved and 0 `isExternal` rows on the corpus | **130 sqlite / 49 jq / 38 redis rows moved `unresolved` → `extOK` with 0 extFAIL** |

### 8b. Fixtures and mutants (the gate's teeth)

| | before this wave | now |
| --- | --- | --- |
| fixtures passing | 53 | **60** |
| live mutants caught | 51/52 | **56/56** |
| retired mutants | 6 | **5** (992 was re-authored, not retired: `exports-visibility-attribute-992` now exists with the five attribute spellings, Form C, #989's control and seven negatives) |
| property violations | 0 on sqlite (never scored on jq) | **0 on sqlite, jq and redis** |
| P13 slices scored | 1 (one machine's paths) | **3**, floors recorded for this box |

New fixtures: `aggregate-specifier-without-body-1001`, `function-local-tagged-type-1002`,
`type-reference-outside-file-1003`, `definition-site-tag-is-not-a-reference-1004`,
`iso-c-type-claim-1005`, `exports-visibility-attribute-992`. Each is `authoredBeforeAnalyzerRun:
false` where its rows are the measured production output, and each pairs with a mutant whose revert is
the exact pre-fix source and whose fact asserts the FIXED behaviour (a fact written the other way
round reports BAD-FACT on a clean analyzer — the harness refusing to convict itself).

### 8c. Final measurement table (production key space, `c-resolution-census.ts`, control PASS ×3)

| population | edges | resolved | ambiguous (same/mixed) | unresolved | extOK | extFAIL | path |
| --- | --- | --- | --- | --- | --- | --- | --- |
| sqlite 120 `.c` / 357 key files / 19,324 names | 60,578 | **41,250 = 68.80%** | 10,984 (2,975 / 8,009) | 3,506 | 4,199 | 20 | 619 |
| jq 45 `.c` / 77 / 2,690 | 14,447 | **8,593 = 60.94%** | 4,219 (4,124 / 95) | 245 | 1,033 | 10 | 347 |
| redis 120 `.c` / 788 / 22,435 | 21,872 | **14,542 = 68.33%** | 3,823 (3,394 / 429) | 1,297 | 1,618 | 3 | 589 |

Per label on sqlite: `uses` 18,482 (16,776 resolved, 316 unresolved) · `references` 10,885 (7,270
resolved, 130 claimed, 1,563 unresolved) · `contains` 3,029 = 100% · `exports` 115 = 100% ·
`overrides` 59 · `instantiates` 96 · `calls` 27,483 (14,077 resolved, 4,080 extOK, 20 extFAIL) ·
`imports` 466 + `part_of` 153 = the `path` column.

### 8d. The residual, by name (nothing absorbed into a rate)

| corpus | distinct unresolved targets | rows | dominant classes |
| --- | --- | --- | --- |
| sqlite | 452 | 3,320 | the GENERATED, unshipped `sqlite3.h` (`sqlite3_vtab_cursor` 273, `sqlite3_vtab` 260, `sqlite3_file` 169, `sqlite3_vfs` 122) · Tcl API 996 rows · JNI (`JNIEnv` 78) · POSIX/system types (`timeval`, `fd_set`, `DIR`, `HANDLE`) |
| redis | 430 | 1,256 | jemalloc's internal API (`mallctl` 54, `xallocx` 40, `tsd_tsdn`, `malloc_mutex_*`) · `timeval` 35 · `va_list` 25 |
| jq | 106 | 246 | `FILE` 36 (now CLAIMED) · `MultiByteToWideChar` 6 · `strdup`/`isnan`/`fileno`/`pthread_once` (POSIX) |

The committed vocabulary set covers Java, Dart, Python, ISO C, ISO C++ and .NET. It has **no POSIX, no
Win32, no JNI and no Tcl**, so those rows cannot be claimed without a charter-level vocabulary change;
they are counted per corpus instead. This is the single largest remaining cause and it is a
vocabulary boundary, not an analyzer gap.

### 8e. Gates at this tree

`run-fixtures.ts --lang c` **63/63** · `verify-c-lane.ts` **PASSED on sqlite, jq and redis at their
WHOLE population — 59/59 live mutants, 5 retired with a reason, 0 property violations, P13a 0 and
P13b scored as a rate** ·
`audit-analyzer-grammar.ts c` **PASS refs=69 unknown=0 unknownFields=0** · `c-citation-probe.ts`
**PASSED** · `c-oracle-verify.ts --selftest` **PASSED** · `m12-truth-drift.ts` 92 pinned facts →
85 / 3 / 4 with the three classified · `differential.ts --lang c` sqlite **98.7% covered / MISSING 122 / unexplained 760** and jq **95.6% /
MISSING 149 / unexplained 242**. Every unexplained row is a class this lane has measured and named:
738 + 240 are `references` the shared oracle cannot derive (attributed row-for-row by
`tmp/c-audit/reference-oracle-attribution.ts`), 22 + 1 are `instantiates`, which the shared differential
declares TRUTHLESS, and 1 (jq) is a macro redefinition the differential has no model of — the class
`c-oracle-verify.ts` now ADMITS with a count (#1013). The MISSING rows are the marker-class `exports`
gap ruled below. ·
`npx tsc --noEmit -p tsconfig.json` and `-p tsconfig.scripts.json` both **clean**.

### 8f. Two more defects, and the classes that are NOT defects

| change | measured before | after |
| --- | --- | --- |
| the `references` REASON CODE asked the use gate instead of the declaration question, so an in-file type could be labelled `type-position-declaration-outside-this-file` | 344 rows / 60 sqlite files, 42 / 45 jq, 9 / 60 redis (9/0/1 after the audit probe stopped counting MEMBER symbols as declarations — both numbers kept in the record) | **0 / 0 / 0** |
| two calls to one callee on ONE line published two byte-identical rows | 57 / 60 sqlite, 271 / 45 jq, 19 / 60 redis | **0 / 0 / 0** (collapse on FULL identity only; a different line or metadata survives) |

Not defects, verified row by row before being written down: 112 `calls` rows with source == target are
recursion (`mkdir_all`, `JimGlobMatch`); the 21/9/2 `uses`+`references` pairs are a member and a tag
of one name (`struct locfile* locfile;` beside `i->locfile`) or a macro beside a typedef.

### 8g. The differential, measured on the WHOLE tree

`differential.ts` rotates its draw every run (a cold pool, `seededPick`), so two 40-file runs are two
different samples and their numbers are not comparable. The closing measurement is a full draw:
sqlite **315 files, 98.5% covered, MISSING 608, unexplained 3,437 (7.9%; `references` 3,315 +
`instantiates` 122)**; jq **45 files, 95.6%, MISSING 149, unexplained 241 (6.9%)**. Every sampled
MISSING row is one label disagreement (`imports (expr)` / `renders (expr)` on a QUOTED include, which
this lane publishes as `part_of`); every unexplained row is a `references` the shared oracle's
declaration-position derivation misses, plus `instantiates`, which has no truth at all.

### 8h. The unexplained `references` column, attributed row for row

The shared oracle's gate is readable: `deriveCCalls` admits a `references` target only when
`declaredTypes.has(name)` — a type THIS FILE declares — while since #1003 this lane also publishes a
reference for a type whose declaration is in a header. `script/m14/tmp/c-audit/reference-oracle-attribution.ts`
applies the oracle's own test to the analyzer's own output (same corpus, same per-file dedupe):

| corpus | unique `references` targets | oracle-admittable | not-admittable | differential's unexplained |
| --- | --- | --- | --- | --- |
| sqlite (315 `.c`) | 4,164 | 849 | **3,315** | **3,315** |
| jq (45 `.c`) | 309 | 62 | 247 | 241 |

The sqlite numbers agree exactly; jq's 6-row residual (2%) is stated rather than rounded away. This
is the last sentence of the lane's DERIVATION finding, and it is a probe anyone can re-run.

### 8i. `imports`/`part_of` resolve in the second key space — the FILE tree

The ruling this lane had been repeating ("a written path and a file stem; no key space can answer
them") was true about the SYMBOL space and stood in for the real question. `c-resolution-census.ts`
now carries a second classifier, `classifyPath`, that resolves each path-class row against the
project's own files — relative to the includer, at the root, as a suffix, by basename, or as an `.in`
template the build stamps — and the control asserts all three branches (a quoted include naming no
file MUST be `pathUnresolved`; an angle include the project does not ship MUST be `pathExternal`; a
shipped header and its stem MUST resolve). Ten checks, and the instrument still exits 3 rather than
printing a rate.

| corpus (closing stride) | path rows | resolved in file space | external | NAMING NOTHING |
| --- | --- | --- | --- | --- |
| sqlite 120 `.c` | 619 | 124 | 464 | 31 |
| jq 45 `.c` | 347 | 139 | 199 | 9 |
| redis 120 `.c` | 589 | 471 | 117 | 1 |

Named rather than averaged (`--list-path-misses`): sqlite's 25 are `"sqlite3.h"` — the header the
amalgamation generates and this repository does not ship — plus `linenoise`, `fts5parse`, `windows`,
`libcmpp-autoconfig`, `autoconfig`; jq's 9 are system headers written in QUOTES (`"stdio.h"`,
`"stdlib.h"`, `"string.h"`, `"locale.h"`, `"errno.h"`, `"float.h"`, `"math.h"` — decNumber's habit);
redis's 1 is `"limits.h"`. On redis's whole tree the audit found 198 before `.in` templates were
counted and 5 after (jemalloc's `jemalloc_test.h.in` ×129, `jemalloc_preamble.h.in` ×63): a
measurement correction, not an analyzer change.

### 8j. What the `ambiguous` column is made of, measured two ways

`script/m14/tmp/c-audit/declaration-model-impact.ts` answers the question the `ambiguous` column begs:
is the ambiguity a property of the LANGUAGE (one entity, several declaration ROWS) or a real name
collision? It may only MERGE declarations or REMOVE candidates, never invent one.

| corpus | ambiguous rows | a C declaration model would resolve | an edge-type KIND constraint would resolve | still two real candidates |
| --- | --- | --- | --- | --- |
| sqlite 120 `.c` | 10,921 | 1,403 = **12.85%** | 4,383 = **40.23%** | 6,511 |
| jq 45 `.c` | 3,897 | 3,426 = **87.91%** | 3,819 = **98.12%** | 73 |
| redis 120 `.c` | 4,604 | 1,774 = **38.53%** | 4,439 = **97.99%** | 91 |

The census now prints the KIND SET of every ambiguous row, which names the cause per corpus: sqlite is
dominated by `constant/function` (6,324 — a name that is a FUNCTION in `src/malloc.c` and a MACRO in
`src/sqlite3ext.h`; the extension API redefining its own names, and both candidates are callable, which
is exactly why a kind constraint cannot collapse it); jq by `function` (3,418 — a prototype beside its
definition); redis by `function` (1,624) and `property` (1,353 — a member name shared by several
structs, where the receiver's TYPE decides and the project name space does not).

Two residues the instrument exposed rather than hid:

- A "names NO compatible kind" column, which must be 0. It was 391 rows on the first draft of the
  compatibility table, and every one was a MACRO: this lane publishes a `#define` as kind `constant`
  (value) or `macro` (function-like/valueless), so a call to `snprintf` on a Windows arm
  (`#define snprintf _snprintf`) names a CALLABLE of kind `constant`, and a `references` to `decFloat`
  (`#define decFloat decimal64`) names a macro that SPELLS a type. The table was wrong, not the
  analyzer; fixed, the column is 2 / 0 / 14.
- The remaining 2 on sqlite are macro-mangled PARAMETER names published as type references
  (`SQLITE_WASM_EXPORT2(void *,sqlite3__wasm_pstack_alloc,(int n))` → `references -> n`), the same
  family as `S_ISCHR(mode)` and `ISZERO(dn)` — sources that are not ISO C, where the grammar's judgement
  says "declaration" and the analyzer follows the grammar rather than second-guessing the language.

### 8k. Ruled: a member's owner is not resolved — with the number that rules it

`script/m14/tmp/c-audit/member-owner-feasibility.ts` asks how often the analyzer could name the OWNER of
a field read from what it already holds (the enclosing function's parameters, a file-scope variable, a
struct/union declaration in the same file — the third test deliberately loose, so this is an UPPER
bound):

| corpus | field reads | owner determinable | not determinable |
| --- | --- | --- | --- |
| sqlite 60 `.c` | 7,936 | 1,390 = **17.5%** (248 parameter · 1,142 local) | 82.5% |
| redis 60 `.c` | 2,430 | 252 = **10.4%** | 89.6% |
| jq 45 `.c` | 1,511 | 634 = **42.0%** | 58.0% |

The residue is not an analyzer gap: the receiver is usually a pointer parameter whose struct is declared
in a header, which is C's per-file model (C-D2). **Ruled: do not emit `<Type>.<member>`.** It would buy
at most 10-42% of the class, replace the contract pinned by `c/field-read-single-edge` with an inferred
target, and introduce false owners wherever the receiver's declaration is ambiguous or macro-mediated —
a false edge is the one thing this lane ranks worse than a bare, honest name.

### 8l. Whole population, at the population the crash guarantee is about

`c-emission-census.ts --cap=0` over every admitted `.c` file on this box:

- **5,002 parsed of 5,002 admitted (38 repositories), 0 parse failures**; 755 tracked-but-absent, 1 over
  the 1 MB cap.
- Its control PASSES against the published whole-population baseline (`instantiates` 182 in 84 files —
  the frozen reading, unchanged, so the run is comparable with the record it is checked against).
- Emitted: `calls` 353,369 (3,991 files) · `uses` 162,225 (3,009) · `references` 106,614 (3,499) ·
  `contains` 15,230 (922) · `imports` 9,381 (2,938) · `part_of` 8,315 (3,628) · `overrides` 860 (269) ·
  `instantiates` 182 (84) · `exports` 146 (14).

Artifact: `validation/m14/fixtures/c/measurements/c-emission-census-whole-population.txt`. So the crash
guarantee is measured at the population it claims, and the frozen baseline still matches — the two
things a stride can never say.

### 8m. `instantiates` at the whole population — the one label with no shared truth

The differential declares `instantiates` truthless, so no gate can convict it, and the lane's own oracle
is a fixture battery (19/19). `tmp/c-audit/instantiates-mechanical-check.ts` closes that gap at the
population it matters for: **182 of 182 rows** name a line carrying BOTH the type (the row's target) and
the allocator its own `metadata.allocator` records — 0 missing allocator, 0 missing type, over 5,002
files. It is a consistency check rather than a semantic truth, and it is stated as such; the first draft
of the check compared the FUNCTION name against the line and reported 182 "failures", which were the
check's own error (the endpoints are now documented in the script).

---

## 9. CLOSING VERIFICATION SWEEP (final, re-run at the closing commit)

Every row is the output of the command beside it at the tree this section is committed in. Nothing here
is quoted from an earlier run.

| check | command | result |
| --- | --- | --- |
| fixtures | `bun run script/m14/run-fixtures.ts --lang c` | **62 pass / 0 fail**, baseline gate: no regressions |
| lane gate, sqlite | `verify-c-lane.ts --corpus <sqlite> --max-files 100000` | **C LANE GATE PASSED — 59/59 live mutants, 5 retired with a reason, 0 property violations, P13a 0, P13b 114/417 files** |
| lane gate, jq | same, `--corpus <jq>` | **PASSED — 59/59, 0 violations, P13a 0, P13b 10/132** |
| lane gate, redis | same, `--corpus <redis>` | **PASSED — 59/59, 0 violations, P13a 0, P13b 45/810, P8 exempts 5 macro-composed-name rows (C-D28)** |

The three gate rows are run over each corpus's **WHOLE** population (`--max-files 100000`: sqlite 354
corpus files, jq 69, redis 747), not the 40-file slice, because that is the population the claim is
about — and raising it is how §10's five defects were found.
| grammar conformance | `audit-analyzer-grammar.ts c` | **PASS — refs 69, unknown 0, unknownFields 0** |
| citation contract | `c-citation-probe.ts` | **PASSED** (3 cited; same-file, unlisted, third-party uncited) |
| lane oracle selftest | `c-oracle-verify.ts --selftest` | **PASSED** (5 cases + comparator control) |
| M12 truth drift | `tmp/c-audit/m12-truth-drift.ts` | 92 facts → 85 still-produced / 3 not-produced / 4 produced-under-another-type |
| resolution census ×3 | `c-resolution-census.ts --repo=<r> --control` | control **10 checks PASS** each; artifacts committed |
| whole-population emission | `c-emission-census.ts --cap=0` | **5,002 of 5,002 parsed, 0 failures**, control PASS against the frozen baseline |
| `instantiates` at population | `tmp/c-audit/instantiates-mechanical-check.ts` | **182 of 182 confirmed** |
| differential attribution | `tmp/c-audit/reference-oracle-attribution.ts sqlite` | **3,315** not-admittable = the differential's **3,315** unexplained |
| typecheck | `tsc --noEmit -p tsconfig.json` | clean |
| typecheck (scripts) | `tsc --noEmit -p tsconfig.scripts.json` | clean **for this lane's files**; the project is red on `script/m14/rust-module-and-bounds-verify.ts` (`'tree' is possibly 'null'`), which belongs to another lane and is reported, not fixed here |

Closing numbers, in production's key space (artifacts under
`validation/m14/fixtures/c/measurements/`):

| corpus | edges | resolved | ambiguous | unresolved | extOK | extFAIL | path (resolved / external / naming nothing) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| sqlite 120 `.c` (key space 357 / 19,329) | 60,581 | 41,255 = 68.10% | 10,984 | 3,504 | 4,199 | 20 | 619 (124 / 464 / 31) |
| jq 45 `.c` (key space 77 / 2,693) | 14,448 | 8,610 = 59.59% | 4,219 | 229 | 1,033 | 10 | 347 (139 / 199 / 9) |
| redis 120 `.c` (key space 788 / 22,440) | 21,872 | 14,540 = 66.48% | 3,827 | 1,295 | 1,618 | 3 | 589 (471 / 117 / 1) |

Whole-population emission at the closing commit (`c-emission-census.ts --cap=0`, artifact
`measurements/c-emission-census-whole-population.txt`, control PASS): **5,002 of 5,002 parsed, 0
failures, 38 repositories, 755 tracked-but-absent, 1 over the 1 MB cap**; `calls` 353,369 · `uses`
162,229 · `references` 106,614 · `contains` 15,244 · `imports` 9,381 · `part_of` 8,315 · `overrides` 862
· `instantiates` 182 · `exports` 146.

### What is NOT done, stated so the word "done" is not a claim it cannot carry

- **`curl` and `libgit2`** are not present on this box, so their measurements are declared
  NOT RE-MEASURED rather than quoted.
- **The C declaration spec** (`src/ast/parallel-indexer.ts`, `src/ast/project-index.ts`) is shared-file
  work this lane has measured (jq 87.9% / redis 38.5% / sqlite 12.9% of the ambiguous column) and
  recorded as an ASK; it is not wired.
- **A POSIX / Win32 / JNI / Tcl vocabulary** does not exist in the repo's citation set, so the largest
  remaining unresolved class (sqlite's Tcl API 996 rows, JNI 78, POSIX types; redis's jemalloc API)
  cannot be claimed without a charter-level addition. Counted per corpus, not absorbed.
- **The six-questions table's historical numbers** have no re-runnable instrument and are marked
  historical in the provenance ledger.

## 10. THE SECOND PASS: what raising the gate's population found

The first closing pass ran the lane gate at its documented 40-file slice. This pass ran the SAME gate
over each corpus's whole population (`--max-files 100000`) — and the properties, which are corpus-wide
by construction, convicted five defect classes the slice had never reached. Each is fixed with a
fixture and a caught mutant; the numbers are the runs in §9.

| # | defect (measured) | where | fix | pin |
| --- | --- | --- | --- | --- |
| #1008 | a `#define` whose replacement list opens with `{` has no usable `name` field — the grammar binds it to a token FROM the replacement list, so the directive carried no symbol at all | 1 directive at sqlite's whole population, 0 in jq/redis | the name is the first identifier after `#define`, read from the PARSE (a NODE inside the ERROR child), never from text | `c/directive-and-macro-name-in-hard-regions-1007`, mutant `c-lane/991-macro-name-not-after-an-error` |
| #1009 | `#ifdef A … #elif B … #else … #endif` NESTS (`#else` is a child of the `#elif`), so a one-level arm walk DROPPED the `#else` arm | jemalloc `mtx.h:8-16`: `mtx_t` published 2 of 3 `lock` members, and the missing one is the POSIX arm this box builds | recursive arm walk | `c/anonymous-aggregate-declarator-name-1011`, mutant `c-lane/1009-else-arm-dropped` |
| #1012 | the same nesting on the UNION path (`lua_bit.c:47-54`: `BitNum` published `n`, never `b`) | redis deps | same walk, union extractor | pinned by `c-lane/957`'s fixture and the differential's `contains` truth |
| #1010 | a member inside an arm was published UNCONDITIONAL, so two arms naming one member looked like two unconditional declarations — not legal C in any compilation | `mtx_t.lock` | `isInsidePreprocessorArm` marks the member, and the `contains` edge states `isConditional` and `memberKind` | fixture above; the two facts are what let P8 and P12 decide instead of guess |
| #1011 | every anonymous aggregate in one body shared the placeholder `anonymous_struct`, so two produced ONE owner with duplicate members | sqlite 3 rows (`sqlite3_geopoly_init`, `Sqlitetest1_Init`) | the declarator names the type (`aFunc`, `gTab`, `lFirst`) — the only handle the source gives it | fixture above, mutant `c-lane/1011-anonymous-aggregate-placeholder` |

Two gate instruments were repaired again rather than obeyed:

- **P13** was a count floor recorded at 40 files; at 354 files it read 114 and failed for arithmetic
  reasons. It is now **P13a**, a ZERO gate ("every `preproc_def`/`preproc_function_def` NODE has a macro
  symbol", 0 over 416 sqlite files), plus **P13b**, the grammar residual scored as a RATE
  (114/414 = 0.275/file; 10/129 jq; 45/807 redis), failing only if the rate grows.
- **P12** (`contains X -> X`) convicted a shape the C standard permits — a member may share its
  container's tag (`typedef struct size_dist { … size_dist_entry *size_dist; } size_dist;`,
  redis-cli.c:10761-10766, 1 row). It now fires only when the edge cannot say what its member is, or says
  its member is a CONTAINER.

**And one fix was written, measured, and DELETED.** #1007 (a `#define` the walk never reaches) looked
like 106 missing macro symbols at sqlite's whole population. The directives are recovered by the pinned
wasm as ERROR nodes with no `preproc_def` at all (`call-shaped-declarator-912.c:58` →
`58:0 ERROR "define BINOP(name)"`), so no extractor can reach them and minting from raw text is refused
for a measured reason. A whole-tree sweep was implemented anyway and proved INERT: with it disabled,
P13a still reads 0 over 416 files, because the walk already reaches every directive node the grammar
produces — including one inside a struct body, which the fixture now pins as a CONTROL. The code is
gone; the class is reported as P13b.

The one class that stays open is **named and counted**: a macro-composed function name
(`TEST_BEGIN(test_x) { … }` parses as a function called `TEST_BEGIN`, so two of them in one file are one
name and their local types collide). 5 rows at redis's whole population, exempted by name in P8 and
printed on every run, ruling **C-D28**.
