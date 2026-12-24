# Lead findings — the index/resolution core (review only)

Review date: 2026-12-04. Repo `backbencher-brain` @ `main`.
Every number below was produced by a command against the LIVE store, read-only:

```
DB=<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db
sqlite3 "file:$DB?mode=ro&immutable=1" "<query>"
```

The store is 3.0 GB. All queries are bounded; no full-table scan of `embedding_vector`
is taken.

---

## 0. The one-line verdict

The index is **not** a graph of the codebase. It is a graph of the codebase's **global
namespace**, with member calls, containment for non-code formats, and every cross-language
seam effectively absent. Three of the four things the product sells — "why does this edge
exist", "what calls this", "which languages hand off to which" — are answered from a store
that cannot currently hold the answer.

The committed record says the campaign is closed at zero open defects. **The store disagrees.**

---

## 1. HEADLINE: the call graph only resolves bare names

`brain_relationship` rows of type `calls` = **457,302**.

| callee shape | rows | bound (`target_symbol_id` non-NULL) | bound % |
|---|---|---|---|
| `a.b()` receiver/member call | **307,277** | **1,830** | **0.6%** |
| bare `f()` | 144,282 | 74,565 | 51.7% |
| no callee expression | 5,743 | 2,283 | 39.8% |

So **67.2% of all call edges are member calls, and 99.4% of them have no target.**
The product's `bb_graph`, `bb_impact`, `bb_analyze callers`, and the orphan detector all
read this table. A member call is therefore invisible to all of them.

### 1a. The specific, fixable sub-population: `this.member()`

```
SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='calls'
  AND json_extract(metadata,'$.calleeExpression') LIKE 'this.%';
-- 11,396 total: 10,484 single-segment (this.X), 912 multi-segment (this.X.Y)
-- bound: 52
```

**11,344 unbound `this.*` calls.** For these the receiver is *not* ambiguous — `this` is the
enclosing class by definition. And the constraint is already stored:

```
-- unbound single-segment this.X where X is a member of the source's OWNER class
-- (src.owner_symbol_id is populated for 90,537 of 217,481 symbols)
10429 of 10484   ← 99.5% resolvable from data already in the store
```
Run twice, identical both times.

So **10,429 edges are resolvable today** from `owner_symbol_id` with no new analysis. This
is the cheapest large win available in the resolver.

### 1a-bis. The honest qualification — my first framing of this was too broad

I initially wrote that "99.4% of member calls have no target" as if all 305,447 were a defect.
Measurement says otherwise, and the distinction decides how the wave should budget:

```
-- unbound member calls, split by whether the callee name exists in the project at all
name exists in project   218,732
stdlib / unknown          86,715
```

And the intersection that is *provably* resolvable from stored data is much smaller than the
headline:

```
-- unbound member call where BOTH the receiver root and the callee are declared in the
-- same file  →  262 rows
```

So the sequence is:

| population | rows | verdict |
|---|---|---|
| all unbound member calls | 305,447 | the headline; **not** a defect count |
| …whose callee name is a project declaration | 218,732 | candidate population needing receiver typing |
| …resolvable from stored data alone (receiver+callee in one file) | **262** | fixable now by the name rule |
| …`this.X` resolvable from `owner_symbol_id` | **10,429** | fixable now by the receiver rule |

**The credit for this correction goes to running the number instead of reading it.** A wave
that started from "305,447 unbound member calls" would have scoped a receiver-type inference
project (months). The measured truth is that the *fixable-now* population is ~10.7k and the
rest needs a type inferencer — a completely different piece of work. Both facts belong in the
record.

### 1b. Consequence the user sees: false dead code

```
-- methods with ZERO bound callers of any kind
3829 of 4180 methods   ← 91.6% of all methods look uncalled
-- of those, how many have an unbound this.X() call naming them
3301                    ← 86% of the "dead" methods are actually called
```

This is a **product-visible lie**, not an internal metric. `bb_patterns` ranks orphans from
this data. Run it on this repo and the top orphan candidates are live, called methods.

### 1c. Why the existing "fix" does not fix it

`src/ast/parallel-indexer.ts:6474` carries the comment
`// BUG 4 FIX: Resolve intra-class receivers (this/self/me) to the enclosing class`.
It executes only when `INTRA_CLASS_RECEIVERS.has(leafForCheck)` — i.e. when the **callee's own
leaf name** is `this`/`self`/`me`. That is the *source-side* receiver rule for edges emitted as
`this -> X`, not the *target-side* rule for `X -> this.foo()`. **The comment and the code
describe different defects.** This is the same class the campaign named repeatedly: a claim
about the producer that is not a claim about the world. It survives in the hot file and reads
as "already fixed".

---

## 2. Containment is 76.8% dangling, and the dangling half is entirely non-code

`contains` rows = 153,733; unbound target = **118,056 (76.8%)**.

| source language | contains rows | unbound |
|---|---|---|
| json | 85,956 | **85,956 (100%)** |
| markdown | 24,836 | **24,836 (100%)** |
| typescript | 24,490 | 90 (0.4%) |
| other | 18,281 | 7,095 (38.8%) |
| javascript | 6 | 0 |

Two distinct defects, not one:

- **JSON**: 100% of containment edges name a *path*, not a symbol —
  target_external is `.scratch-php-cause-census.ambiguous`, `<file>.dumpDigest`, etc.
  These are JSON-key paths. The row is an "edge" to nothing, and it carries 85,956 rows of
  a table every graph tool scans.
- **Markdown**: 24,836 edges from a heading to its child text, target unbound, **while
  49,269 markdown symbols exist with those names** — so the target *is* resolvable and the
  resolver simply does not attempt it for markdown. (Caveat: matching by name alone across
  a document is collision-prone; the naive resolution is why it was probably skipped. The
  defect is the absence of a scoped rule, not the absence of a name.)

A `contains` edge with no target is not a relationship. It inflates the edge count the
product advertises on its health screen while contributing nothing to any graph.

### 2a. `is_cross_file` is wrong on these rows

Every unbound `contains` row above stores `is_cross_file = 1`, because the resolution pass
that recomputes the flag only runs for rows it binds. The column therefore means "a
different file was involved" on some rows and "nothing was resolved" on others.

---

## 3. Cross-language: 20 marked edges, 0 in product source

```
SELECT COUNT(*) FROM brain_relationship WHERE is_cross_language=1;  -- 20
```
Breakdown: subprocess 14, http-contract 2, import-path 2, generated-code 1, ffi 1.

**Every one of the 20 source files is under `docs/`, `script/`, `test/` or `validation/`:**

```
docs/index-integrity/WAVE3-NEW-DEFECTS.md
script/m25/run-vscode-e2e.mts
script/m14/completion-gate.ts
...
validation/cross-language-fixtures/bridges/scripts/runner.ts
validation/cross-language-fixtures/bridges/api/client.py
```

So the number of real cross-language hand-offs in product source is **0**, not the 18 the
record states (`REQUESTS.md` RQ-3, `CAMPAIGN-STATE.md`) and not the 1,191 it cites as the
denominator. The record is measuring fixtures and calling them hand-offs.

### 3a. The fake-binding guard WORKS — and the residual 3 are a different bug

The docs-reconcile lane reported "**2** real `src/` hand-offs, not 0", because 2 of the 20
rows have an endpoint under `src/`. I checked both rows before accepting that correction, and
then the cross-language lane found the full mechanism. The correction was wrong, but reading
it was how the real finding surfaced.

**The guard is real and it works.** `applyP02BindingGates` (`src/ast/parallel-indexer.ts:4028`)
is a single refusal point called on all three arms:
`:6948` (insert-time), `:8130` (deferred full pass, ordered *before* the evidence pass at
`:8155`), `:11549` (bounded `--changed` arm). It refuses on two rules —
`refused-non-code-target-language` (target in markdown/yaml/json/css/html/…,
`src/ast/analysis-exclusions.ts:112-117`) and `refused-cross-language-leaf` (endpoint files in
different language families unless the pair is in `P02_BRIDGE_PAIRS`,
`parallel-indexer.ts:3986-4004`).

Live proof it bites, and that the record's named collisions are **gone**:

```sql
-- bash builtins as the TARGET of any cross-language edge
WHERE ts.name IN ('cat','head','tail','dirname','echo','cp','ls',...) AND sf.language <> tf.language
--> 0 rows          (the record's 74 bash→TS fakes: removed)
-- markdown/json as TARGET of a non-markdown/json source
--> 0 rows          (the record's 266 TS→markdown `Number` fakes: removed)
```

Refusal markers now present in the shipping stores:

| store | refused-non-code-target | refused-external-claim | refused-cross-language-leaf |
|---|---|---|---|
| this repo | 130,255 | 58,793 | 2,089 |
| aspnetcore | 89,877 | 1,768 | **9,828** |
| bettercap | 32,629 | 5,901 | 82 |
| SampleApp | 307,290 | 60,959 | 8,061 |

**So the two `src/`-touching rows are not hand-offs — they are the residual fake-binding class
surviving in the other writer.** Both are:

```
docs/index-integrity/WAVE3-NEW-DEFECTS.md : code_block.bash --subprocess--> src/ast/engine.ts : wasmCleanupHooked
docs/index-integrity/WAVE3-NEW-DEFECTS.md : code_block.bash --subprocess--> src/project/schema.ts : ProjectID
```

A fenced ```` ```bash ```` block inside the defect-ledger document contains
`execFileSync("npx", ["tsx", "bin/bb", ...])`; `deriveSubprocess` scans `brain_symbol.source_text`
for spawn literals **without checking that the symbol's file is code**, so a documentation
example of the tool demonstrates itself and becomes a "hand-off" in the product. A third
identical row exists in `validation/m14/proposals/`.

The structural defect is that the guard and the derived-bridge pass **disagree**: all 16
residual cross-family rows carry `metadata.xlDerived = 1`, written by the pass that runs
*after* the gate (`cross-language-evidence.ts:361` → `cross-language-bridges.ts:268`). Against
a policy list (`P02_BRIDGE_PAIRS`) that the gate enforces and the bridge writers do not.

**Correct reading of the 20 rows:** 0 product hand-offs; 3 documentation name-collisions; 13
legitimate file-level hand-offs between `script/` files; 4 fixture rows. The "2 in src/" was
markdown prose pointing at `src/`, which is the defect, not the counter-evidence.

RQ-3's status is "PARTIAL — the honest weak point". The measured status is **NOT STARTED in
product source**, which is a different and more urgent statement: work landed against
fixtures and no production seam has ever been marked.

### 3b. THE DECISIVE NUMBER — aspnetcore, a real 7-language repository

This repo cannot answer the cross-language question (see 3a). The lane found real polyglot
corpora already indexed on this machine and I verified the census independently.

**aspnetcore** — real upstream Microsoft repo, 127,562 C# symbols + 4,525 TypeScript + 3,019
C++ + PowerShell, indexed at `~/.bb/projects/c5afae0c…`. The whole store:

| measurement | value |
|---|---|
| relationships | 1,101,917 |
| `is_cross_language = 1` | **905** |
| … include-chain | 904 |
| … import-path | 1 |

And the complete population of every edge whose two endpoints sit in files of **different**
languages, regardless of the flag:

```
SELECT sf.language||'->'||tf.language, COUNT(*)
FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
WHERE sf.language <> tf.language GROUP BY 1 ORDER BY 2 DESC;
-- cpp->c 924 | c->cpp 5 | javascript->typescript 1
```

Verified by me, twice, exact match:

> **On a 1.1-million-edge index of a real repository containing 7 code languages, the entire
> cross-language edge population is 930 edges = 0.084% — and 929 of the 930 are the C/C++
> header graph**, which is one compiler toolchain under two language labels, not a hand-off.
>
> **Real inter-language hand-offs found: 1** (a single javascript→typescript row).
> C#→TypeScript 0. C#→F# 0. protobuf→C# 0. TS→JS 0. C#→C++ P/Invoke 0.

The C/C++ `include-chain` mechanism genuinely works (spot-checked: `avoid_restart.cpp` calls
`DBGERROR_HR` `#define`d in `dbglib.h`). It is the only detector with a real population on a
real repo, and it proves the *mechanism* is sound. It also proves the *product* is not doing
what it claims, because a language family is not a bridge.

### 3c. The mechanisms did not fire while their evidence was present

This is the negative control that makes 3b a finding rather than an absence of evidence.
aspnetcore contains what the other detectors look for, and they produced **zero** rows:

| mechanism | evidence present in aspnetcore | detector output |
|---|---|---|
| http-contract | 541 `[HttpGet`/`[HttpPost` route attributes in C#; 7 `fetch(`/`axios` sites in TS/JS | **0** |
| generated-code | 9 `<auto-generated>`/`DO NOT EDIT` markers; 25 `.proto` files | **0** |
| subprocess | 4,317 PowerShell/bash files | **0** |
| ffi | no DllImport-bearing symbols in the sampled population | 0 |

The http-contract cause is visible in the detector design
(`cross-language-bridges.ts:801-824`): definitions and requests must share an **exact normalized
path literal**. ASP.NET attribute routes are relative to a controller template
(`[Route("api/[controller]")]` + `[HttpGet("{id}")]`), so the literals can never match as
strings. Composing controller template + action template — a real endpoint-resolution step —
does not exist. **541 real routes produce 0 edges.**

That is the shape of the gap: not "the mechanisms are unimplemented" but "each mechanism
matches surface syntax instead of resolving the actual indirection".

### 3d. Why this repo cannot prove the pitch, quantified

The repo is 131,134 TypeScript symbols out of 217,481 total. The other 86,347 break down as:

| language | symbols |
|---|---|
| json | **46,339** |
| markdown | **29,437** |
| graphql | 4,203 |
| javascript | 2,441 |
| bash | 1,278 |
| python | 742 |
| yaml | 741 |
| **all 43 remaining languages combined** | **~1,166** |

**21.3% of the "symbols" index are JSON keys; 13.5% are markdown prose.** Together 34.8% —
more than a third of the population the health screen advertises is data and documentation,
not code. And every language beyond TS/JS/MD/JSON has fewer than 200 symbols, with most
under 30. Cross-language can never be validated here: there is no second language of any
size to hand off *to*. This is precisely why RQ-3 rested on fixtures, and it is not a
process failure — it is a corpus limitation that no amount of resolver work fixes.

**This is also why §3b matters.** The lane was right to go looking for an indexed polyglot
corpus rather than accept "we can only test on fixtures": aspnetcore was already on this
machine, and its census turns a process complaint into a product measurement. Cross-language
work does not need a new corpus — it needs the corpus that already exists to become the
gate's input.

---

## 4. `context` is a template, not a why

- non-NULL: 526,961 of 775,926 (67.9%)
- **distinct values: 1,237** — for 527k rows
- rows whose `context` mentions the target symbol's own name: **3,666 (0.7%)**

Top values:

| count | context |
|---|---|
| 117,818 | `contains of an unresolved external name` |
| 81,796 | `calls of an unresolved external name, consumer role` |
| 76,446 | `calls of an unresolved external name, bound by i13-ranked, consumer role` |
| 50,753 | `calls of an unresolved external name, bound by r1-qualified-name, consumer role` |

The string is derived from `relationship_type` + binding status + `role`. It is a
**restatement of columns already stored**, rendered as prose. A reader learns nothing they
could not read off the row, and nothing about the *code*.

### 4a. A hypothesis I had, and the measurement that killed it

My first guess was that `context` is written before the later resolution passes bind the
row and never rewritten, so 527k strings would be stale about the very fact they describe.
**That is false. The measured contradiction population is 0:**

```
SELECT COUNT(*) FROM brain_relationship
 WHERE target_symbol_id IS NOT NULL AND context LIKE '%unresolved%';
-- 0
```

For `calls`, the cross-tab (run twice, identical):

| target bound | context | rows |
|---|---|---|
| unbound | says "unresolved" | 229,228 |
| unbound | NULL | 149,396 |
| bound | other text | 36,286 |
| bound | NULL | 42,392 |

So `context` never claims "unresolved" on a bound row. The writer is more careful than the
shape of the defect suggested. **I record this as a refutation of my own claim** — it is the
kind of number that would otherwise have gone into the wave as a defect and cost a lane a
day. The real defect in §4 stands on its own: the string is a template (1,237 distinct
values, 0.7% naming the target), not a per-edge reason.

### 4b. What `context` NULL actually means — and it is the *useful* signal

`context` NULL is not missing data. It splits cleanly by how the row was produced:

- **unbound + NULL (149,396 calls)**: 123,433 are member calls, 26,103 are declared external
  (`isExternalTarget=1`). NULL here means "no why was ever claimed" — correct, and honest.
- **bound + NULL (42,392 calls)**: bound by `r1-qualified-name` 23,470, `i13-ranked` 13,046,
  `r2-bare-name` 5,828. NULL here means "resolved by the later pass, which wrote no context".

So `context` coverage (67.9%) is an artifact of **which code path wrote the row**, not of the
code. That is the field-answers-two-questions defect with the polarity reversed from what I
assumed: the column is not stale, it is **two different facts sharing one column, one of
which is empty**.

Notably `imports` — 32,994 rows, the edge type that carries module-level architectural
structure — has `context` on only 91 rows (0.3%). The one edge type where a "why" would be
most useful is the one with essentially no enrichment at all.

### 4c. The exact identity, verified by the enrichment lane

The enrichment lane found the mechanism behind 4b, and I verified it independently:

```
SELECT (source_symbol_id IS NULL), (context IS NULL), COUNT(*)
FROM brain_relationship GROUP BY 1,2;
-- 0|0|526,961
-- 1|1|248,965
-- (zero rows in the two mixed cells)
```

**`context` is non-NULL if and only if `source_symbol_id` is non-NULL.** A perfect 0/0
correlation across 775,926 rows. Therefore:

> **`context` coverage is not a measure of enrichment. It is a measure of how many edges got
> a resolved SOURCE.** The column cannot report on the "why" because it is structurally
> coupled to a different fact entirely.

This is the campaign's named defect class in its purest form: *one field read as the answer to
two questions*. The doc says "context 68.34% = the why is fixed". The number is real; it is
answering "did the source resolve", not "is there a why".

### 4d. A genuine contradiction in `context` (found by the lane, verified by me)

```
SELECT COUNT(*) FROM brain_relationship
 WHERE target_basis='external' AND context LIKE '%unresolved%';
-- 37,664
```

`target_basis='external'` means the schema *knows* this is a deliberately-external target
(`isExternalTarget=1`). The narrator still calls it **"unresolved"** — there is no `external`
branch in the head clause at `enrichment.ts:1276`. So 37,664 rows tell the reader the target
could not be resolved when the store knows it was correctly classified as external. Between
my §4a refutation and this, the useful lesson is that the defect was in a different clause
than the one I guessed at.

---

## 5. Column truths (lead-measured; the schema lane extends this)

### 5.1 Columns that are structurally empty, not sparsely populated

Of 217,481 symbols:

| column | non-NULL | note |
|---|---|---|
| `is_setter` | **0** | never written by any language |
| `is_getter` | 2 | |
| `is_override` | 7 | |
| `is_declaration` | 3 | the resolver is documented to *read* this |
| `docstring` | 89 | |
| `api_contract_path` | 38 | |
| `generic_parameters` | 106 | |
| `super_types` | 136 | heritage logic is documented to *depend* on this |

`super_types = 136` against **213 heritage edges** (`extends` 81 + `implements` 82 +
`overrides` 50). The column that exists so heritage can resolve cross-file holds fewer rows
than the edges that need it.

### 5.2 `source_text` — 20.4% coverage, and the gap is by symbol *kind*

| symbol_type | total | with source_text |
|---|---|---|
| function | 22,545 | 22,545 |
| class | 13,418 | 13,418 |
| method | 4,180 | 4,180 |
| interface | 2,026 | 2,026 |
| type | 11,861 | **2,018** |
| property | 75,003 | **0** |
| constant | 74,262 | **0** |
| variable | 12,530 | **0** |
| module | 1,125 | 0 |

The admission rule is by kind (this is W7, correctly fixed as "per kind AND language"), so
the zero rows above are by design for *storing a body*. The open question the review must
settle is the *retrieval consequence*: a word appearing only inside a property initialiser
is unreachable by content search. (Delegated to the schema lane with a concrete test.)

### 5.3 `brain_file.indexed_at` is never written — and the reason is instructive

```
SELECT COUNT(*) FROM brain_file WHERE indexed_at IS NOT NULL OR indexed_at<>'';  -- 0
```
7,383 of 7,383 NULL. A column whose name promises a timestamp per file, populated by
nothing.

There *are* two writers in the tree — `cross-language-intelligence-persister.ts:784` and
`cross-language-intelligence.ts:884` — but both write only a **placeholder** `brain_file` row
on an id of the form `cross_lang_file_<uuid>`, created when the cross-language persister meets
a file the index has not seen. On this store:

```
SELECT COUNT(*) FROM brain_file WHERE id LIKE 'cross_lang_file_%';  -- 0
```

No placeholder was ever created, so the only writer of `indexed_at` never fired.
**The main indexer, `src/ast/parallel-indexer.ts`, never sets `indexed_at` at all** — grep
finds zero occurrences. So `indexed_at` is a schema column the primary write path does not
know about, reachable only from a fallback that did not run.

`last_modified` (7,383) and `file_hash` carry the real freshness facts; `indexed_at` is dead
schema. This is the "column exists, promises a fact, no producer" class the owner named — and
it is not a data problem, it is a missing implementation in the hot file.

### 5.4 `brain_import.is_dynamic` is never written

0 of 32,978. `resolved_symbol_id` 8,968 (27.2%), `imported_as` 3,994 (12.1%).

### 5.5 `visibility` is 100% populated and mostly an initialiser (verified)

The schema lane classified this as a "B — populated but a lie" and I verified the mechanism:

```
-- non-code symbols: visibility = 'public'
json + markdown + yaml + graphql + toml  →  80,781 of 80,781 = 100% 'public'
```

The writer is `parallel-indexer.ts:5641` `symbol.visibility || "public"`. A JSON key or a
markdown heading has no visibility at all — the analyzer publishes none, so the `|| "public"`
fallback fires and stores a fact that was never measured.

This is not cosmetic, because a consumer reads it as a *fact about the code*:
`src/intelligence/doc-engine.ts:1313` treats `visibility === 'public'` as "exported", so
80,781 data and prose symbols are reported as exported API surface. **A default is being read
as a measurement** — the campaign's named defect class, still live in the shipped writer.

---

## 6. Duplicate edges: 25,805 excess rows are true double-emission

Two questions that must be asked separately, because the answers differ:

```
A -- groups duplicated INCLUDING line_number (same site, same pair, twice)
   1,756 groups · 25,805 excess rows
B -- groups duplicated IGNORING line_number (same pair at different lines)
   15,404 groups · 77,432 excess rows
```

`A ⊆ B`, so the split is:

| class | groups | excess rows | meaning |
|---|---|---|---|
| duplicated **at the same line** | 11,756 | **25,805** | **true double-emission** — one call site stored twice |
| duplicated at **different lines only** | 3,648 | 51,627 | legitimate multi-site — a callee called from several lines |

So **25,805 rows are redundant**, not the 15,404 I first wrote. My earlier sentence in this
file ("11,756 distinguishable only by line_number") had the polarity inverted — the 11,756
are precisely the ones that are *not* distinguishable by line. Third self-correction of this
review; the corrected numbers are the ones above.

The consequence matters for the "dedupe" instinct: 3,648 groups (51,627 rows) are REAL call
sites. A naive `DELETE ... GROUP BY source,target,type` would delete 77,432 rows and destroy
51,627 genuine call sites to remove 25,805 redundant ones. **Any cleanup must key on
`line_number` and must count both populations before acting.**

### 6a. Self-loops are NOT a defect — refuted by measurement

I measured 1,438 rows where `source_symbol_id = target_symbol_id`
(`calls` 1,381, `references` 43, `overrides` 10, `exports` 3, `decorates` 1, `uses` 1) and
was about to file them as reconstruction artifacts. They are recursive functions:

```
SELECT CASE WHEN json_extract(metadata,'$.calleeExpression')=s.name
            THEN 'callee==name (recursion)' ELSE 'other' END, COUNT(*)
FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
WHERE r.source_symbol_id=r.target_symbol_id AND r.relationship_type='calls'
GROUP BY 1;
-- callee==name (recursion) 1,362 | other 19
```

1,362 of 1,381 are `walk` calling `walk`, `dump` calling `dump` — true recursion. Only 19
are unexplained. **A self-loop is the correct edge for a recursive call**, and any "cleanup"
that removes them would delete a real fact. Second self-refutation of this review; both are
recorded rather than deleted.

---

## 7. The defaults that make taints empty

`brain_taint_flow` = **0 rows**. `brain_security_flow` = 57.

The legacy taint table is written only under `securityLegacyEnabled()`, which is
`env[SECURITY_LEGACY_ENV] === "1"` (`src/intelligence/security/rebuild/store.ts:49`).
So on a default run the table the schema, the health battery (partially), and
`docs/BB_SECURITY.md` describe **cannot be populated**. The enrichment lane verified the
other half: the default pipeline writes `brain_security_flow`, and its 57 rows are **real
leads** (35 files, 4 rules, all `state='lead'`, source+sink set on 57/57, 8 genuine
env→exec pairs) — but **0 of them are under `src/`** even though 313 `src/*.ts` files use
`spawn`/`exec`. So the security surface is populated by a rebuild with a restricted corpus,
not by the default index pass over product code.

The recommendation from that lane — **keep the table, and fix the consumer** rather than drop
it — is sound, and I adopt it: the table's emptiness is *declared*, a rollback path is proven,
and a removal condition is already written for 0.3.0. The defect is that
`bb_security/handler.ts:206-243` composes its coverage note from the empty archive, so the
tool narrates a scope it did not measure.

---

## 7b. THE RELEASE BLOCKER: `dist/` is 20 hours stale and the parity gate cannot catch it

This is the defect with the widest blast radius in the review, because it invalidates every
measurement taken through the CLI.

```
dist newest file      : 2026-12-04T01:16:50Z
newest tracked src    : 2026-12-04T21:34:19Z   (src/ast/type-inference.ts)
delta                 : 20h 17m
src files newer than dist: 26
```

`dist/` is gitignored (`.gitignore:5`) but **shipped** via `package.json files:["dist/"]`, and
`bin/bb` runs the bundle. So anyone running a locally installed `bb` right now is running code
up to 26 source files behind `src/`.

The parity gate is real and honest. `script/verify-engine-dist-parity.ts:110-118` fails hard
on exactly this condition, and it is wired into `npm run verify`. **But it can never fire
there:**

```
"verify": "npm run build && bun run audit:... && ... && bun run script/verify-engine-dist-parity.ts && ..."
```

`verify` begins with `npm run build`, which rebuilds `dist/` to be newer than `src/`, and *then*
runs the staleness check. **The check is structurally unfalsifiable in the only chain that runs
it.** This is the campaign's own rule — *"a gate never seen to fail does not exist"* — defeated
by script ordering rather than by a tautology, which is why it survived the previous sweep.

Measured: run standalone, it FAILS 11/12 with the exact delta above. It is only green inside
`verify` because `verify` rebuilt the thing it is checking. (The gates lane independently
reached the same conclusion.)

**Fix is one line of ordering**, not a new gate: move the parity check to run *before* the
build, or add a separate `verify:dist` that assumes no build and wire the CI to call it first.
No agent can safely do this mid-wave — it belongs to whoever owns the release chain.

**What this means for the review itself:** every number in these documents came from the
**store** (SQL), not from `bin/bb`, so the review is unaffected. But every measurement *the
next wave takes through the CLI* until dist is rebuilt is a measurement of old code. Rebuild
`dist/` first, announce it, then measure.

---

## 8. What this means for the wave

Ordering by measured value per unit of risk:

1. **`this.member()` resolution from `owner_symbol_id`** — 10,429 edges resolvable from
   stored data; removes the false-dead-code class that hits users first. Resolver core =
   lead-only file.
2. **Member calls in general** — 305,447 unbound. Needs a receiver-type rule, not a name
   rule. This is the single largest graph defect and must not be mistaken for a tuning job.
3. **`super_types` / `is_declaration` writers** — heritage and declaration-preference
   resolution cannot work while these are 136 and 3.
4. **`context` rewritten after resolution** — 527k stale strings; and the redesign of what
   "why" means when the row is already fully described by its columns.
5. **Cross-language product seams** — 0 today. Fixtures do not count. Needs a real polyglot
   repo (the cross-language lane is checking what is on this machine).
6. **Containment for json/markdown** — 110,792 non-edges that inflate a headline number.
7. **Schema/dead-column sweep** — `indexed_at`, `is_dynamic`, `is_setter`, and the taint
   table decision.

Everything in 1–4 lands in or around `src/ast/parallel-indexer.ts` (12,055 lines), which the
standing rule makes **lead-only**. That is the real constraint on this wave: four of the
seven top items serialize through one file and one owner.

---

## 9. Method note — what I did NOT do

- No `bb index` run. Every number is from the existing store.
- No re-build of `dist/`; the gates lane is checking dist staleness.
- **One of my own claims was refuted by measurement and is recorded as such in §4a**
  (the "stale context" hypothesis: 0 rows, not 527k). It stays in the file because a
  withdrawn claim correctly written down is a result, and deleting it is how the same
  guess returns.
- Every published number was produced by a query run at least twice, serially, in this
  session. Numbers I could not reproduce are not here.
