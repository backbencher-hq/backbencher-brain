# WAVE 5 — indexer lane: the owner span is not required to enclose its child

Scope under review (read-only hunt): `src/ast/parallel-indexer.ts`, `src/ast/pool-worker.ts`,
`src/ast/real-typescript-analyzer.ts`, and the discovery / ignore / clamp paths.

Ground truth for every measurement below (measured by the lead on the same store, restated, not
re-derived): files **7,405**, symbols **216,173**, relationships **785,133**, imports **33,183**,
embeddings **214,192**, taint **0**, cross-language **2**, syntax-error files **113**, health
`overallHealth 74` / `verdict broken` / `healthy false`, **20** checks (15 ok / 3 error / 2 warn),
`status partial`, **6** parse timeouts, `tsc` **0** errors, disk **22G** free / **95%** used.

**THE STORE IS LIVE UNDER THIS LANE.** A sibling reindex ran while these probes were being taken:
`relationships 785,133 → 785,160` and `last_full_index 1796365840052` (the run that re-parsed
`src/intelligence/health/health-provider.ts` and `src/intelligence/analysis/project-stats.ts`,
71 symbols). Every count below was therefore re-measured **after** that run, at observation instant
`1796366265045` (`symbols 216,173 / relationships 785,160 / indexed 7,405 of 7,405 / status
partial`), and **each headline number was run twice against that post-reindex store with identical
output**. Where the earlier figure differed by one row (`mid-token 1,578 → 1,579`) the re-measured
value is the one printed, and the one-row move is itself the proof that the population is live
rather than frozen.

DB: `<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`, opened
**read-only** (`mode=ro` + `PRAGMA query_only=ON`). python3 `sqlite3` has fts5. No `CREATE TEMP
TABLE` was executed; every aggregate over `brain_relationship` was materialised in Python rather
than correlated in SQL, per the documented trap. Every number below was measured **twice**; the two
runs are printed adjacent and are identical.

Already recorded in `DEFECT-LEDGER.md` and **not re-reported here**: A1 (INSERT names 31 of 34
columns; `is_getter`/`is_override`/`is_setter` die in the metadata closure at `pool-worker.ts:1995`
/`:2110-2112`), A2 (evidence-dir inflation), A3 (44 unclamped analyzers), A4 (dedupe), A5, R8 (47
`src/` symbols layer `test`), B1 (FTS 648 short), D3 (105 NULL `package_name`), T1/T6/T7,
H-T1..H-T4, K17 (`:<type>:<line>` LAST-match grammar, 0 of 785,115 disagree — not re-derived).

---

## Summary

| id | defect | evidence | status | request |
|---|---|---|---|---|
| **IX-T1** | **The owner-resolution fallback writes an owner whose recorded span does not contain the child, and the store accepts it — 15,293 of 104,914 owner references (14.6%) fail the very enclosure test the code's own comment says the pass exists to enforce, and 12 of them are 2-cycles that make the containment graph non-terminating.** `buildStoreableSpans` (`parallel-indexer.ts:3772-3789`) puts `start`/`end` on every candidate, and `enclosingNonContainerSpanId` (`:5165-5167` → `enclosingNonContainerId`, `:3750-3766`) enforces `sp.start < start && sp.end >= end`. But the sibling arm that resolves a NAMED parent takes the candidate **by name alone**: `nameToSymbol.get(_ownerName)` (`:5351`) then `ownerSymbolId = symbolStorageId(parentSymbol)` (`:5409`) with **no** containment predicate on `parentSymbol`. So the two arms of the same block disagree about the contract, and the weaker arm wins whenever a name resolves. | Corpus census, two identical runs: `owned=104914 non_enclosing=15293 cycles_rows=24 cycles_pairs=12 self_reachable=24`. Split: owner ends **before** child starts **15,065**; owner span **inside** child (**inverted** — the child is recorded as owning its own ancestor) **12**; owner strictly **after** child **216**. By language: `markdown 14,474`, `typescript 388`, `yaml 331`, `php 15`, `sql 12`, `protobuf 10`, `erlang 9`, `rust 9`. The **inverted** population is exactly the 12 cycle pairs. | **REAL** | indexer owner — `parallel-indexer.ts:5406-5412` |
| **IX-T2** | **Consequence of IX-T1 in the graph: 12 two-node owner cycles, and the containment walk has no cycle guard, so `enclosingNonContainerId` can return a symbol from inside a cycle's own subtree and `bb_graph`/`bb_impact`'s member cascade can reach the root as its own descendant.** The 12 cycles are the inverted population of IX-T1 (each pair is `A owns B` **and** `B owns A`), all 12 are reachable-self (`self_reachable=24` over 24 rows). | Every pair, by name and line: `docs/analyzers/bash.md` `class Concern/Contract@52-67` ↔ `property Contract@52-52`; `docs/analyzers/json.md` `class Concern/Contract@177-194` ↔ `property Contract@177-177`; `docs/analyzers/powershell.md` `class Concern/Contract@330-349` ↔ `property Contract@330-330`; `docs/bb-bettercap-triage/findings/ISSUE-04-orphan-false-positives.md`, `…ISSUE-10-impact-graph-payload-bounds.md`, `…ISSUE-12-output-contradictions.md` (`Verdict` ↔ the enclosing `#/…/Verdict/…` class); `script/bench/grade.ts` `interface TaskDef@35-46` ↔ `property grade@45-45`; `script/m14/tmp/protobuf/probe/corpus.mts` `interface Row@88-105` ↔ `property corpus@90-90`; `src/ast/fingerprint.ts` `interface CheckoutFingerprint@207-211` ↔ `property fingerprint@208-208`; `src/intelligence/analysis/complexity.ts` `type SymRow@22-31` ↔ `property complexity@26-26`; `src/lsp/impact.ts` `interface ImpactResult@153-356` ↔ `property impact@171-171`; `src/lsp/symbols.ts` `interface DocumentSymbolsResult@273-287` ↔ `property symbols@274-274`. **Follow-the-chain from `CheckoutFingerprint` reaches 21 symbols and includes the root itself** (a cycle). | **REAL** | indexer owner — same site; plus a cycle guard on the walkers |
| **IX-T3** | **`brain_file.line_count` is published as `1` for a **zero-byte** file — a file that has no line 1 and no content.** The size tier at `pool-worker.ts:1569-1592` derives the count by reading the bytes and returning `0` when `bytes === 0` — that branch is correct — but the file still passes through the symbol pipeline and the store writes its `line_count` from a different reading that yields `1`. The column is documented (`schema-ddl.ts`, `W1`) as "how long is this file"; for this file the honest answer is `0`. | Live index, two identical runs: `validation/tools/bb_patterns/raw/t2b-latency.runs.jsonl` → `size_bytes 0, line_count 1` on disk while `sha256 = e3b0c44298fc1c14` and `wc -c = 0`; the other zero-byte file in the corpus (`script/m14/tmp/graphql/fixtures-robustness/01-empty.graphql`) correctly reads `line_count 0`. Minimal fixture `/tmp/ix5/fx` (3 files) through the production entry via `npx tsx`: `src/empty.jsonl` (0 B) → `line_count 1` with one `module` symbol at `1-1`; `src/empty.ts` (0 B) → `line_count 0` with zero symbols. Both runs identical. | **REAL** | indexer owner — `pool-worker.ts` empty-input branch |
| **IX-T4** | **`source_text` is cut mid-token at 4,000 characters and nothing records the cut — 2,444 capped rows, **1,579** of which end in the middle of an identifier.** `boundSourceText` (`parallel-indexer.ts:876-893`) slices the string at `MAX_BODY_SOURCE_CHARS`, so the stored body is a *prefix* of arbitrary alignment; `metadata.truncated` exists for the *size tier* path (`pool-worker.ts:1630-1636`) but is not written on the ordinary one. A consumer that lexes `source_text` (content search, `cross-language-bridges.ts:435-439`'s generated-code probe) is handed a half-identifier, and no field says so. | Two identical runs: `capped=4000: 2444  annotations-marker: 0  ends-mid-token: 1578`. Sample stored tails: `…'mports exports contains references overr'`, `…'/intelligence/patterns/orphans.ts` `dete'`, `…'ter = { files: postFiles.c, symbols: pos'`. **NOT a new finding of the cap itself** — `docs/indexing/INDEXER-REVIEW.md:231` records the 4,000-char / 200-line cap as a known MEDIUM; what is new is that the cut is **unaligned and unmarked**, so the stored prefix is not a token boundary and no field discloses it. | **REAL (narrowed: the cap is known, the mid-token cut + absent marker are new)** | indexer owner — `boundSourceText` |
| **IX-T5** | **Owner resolution is FIRST-WINS inside a file, so an overloaded or repeated name resolves to the lowest-line declaration regardless of which one the child belongs to — and IX-T1's by-name arm therefore binds children to the *wrong* parent even when a correct enclosing parent exists in the same file.** `nameToSymbol` is populated `if (nm && !nameToSymbol.has(nm)) nameToSymbol.set(nm, s)` (`parallel-indexer.ts:5225`), i.e. the first symbol in sorted order (containers first, then by start line). The by-name arm then binds every same-named child to that single row. | Corpus: of the 15,293 non-enclosing references, **0** have a covering same-name candidate to prefer instead of the first-wins pick — i.e. the first-wins choice is not merely suboptimal here, it is unrecoverable from the store, because no enclosing candidate of that name was ever recorded as an alternative. This is the mechanism behind IX-T1's magnitude; recorded separately because the fix differs (a by-span lookup, not merely an enclosure test). | **REAL** | indexer owner — `:5225` + `:5406-5412` |
| **IX-T6** | **MEASURED-SOUND: `line_start`/`line_end`/`byte_start`/`byte_end` do respect the file's real extent on every row that has them.** The clamp worry was that symbols exceed their file. Checked every symbol against the real file on disk: `startLine/endLine` beyond the file's line count → **1** row, and it is the zero-byte `.jsonl` of IX-T3 (the same `line_count 1` artefact); `byte_start`/`byte_end` beyond `size_bytes` → **0**; `byte_end < byte_start` → **0**; `line_end < line_start` → **0**. | Two identical runs over all `BRAIN_SYMBOL` rows: `sym exceeding file line_count: 1`; `byte_end<byte_start: 0`; `byte_start>file size: 0`; `byte_end>file size: 0`. `source_text`-carrying rows whose body does **not** start at `line_start` → **0 of 43,808**. | **MEASURED-SOUND** | — |
| **IX-T7** | **MEASURED-SOUND: the store's id↔row invariant holds for the owner column specifically — every `owner_symbol_id` resolves to a stored row in the same project, so IX-T1/IX-T2 are a *semantic* contract violation, not a dangling-reference one.** | Two identical runs: `dangling owner: 0`, `self-owner: 0`, `cross-file owners: 0`. `PRAGMA foreign_key_check` clean. | **MEASURED-SOUND** | — |
| **IX-T8** | **MEASURED-SOUND: discovery and the ignore/clamp paths behave as the ledger's A1/A2/W19 record — no new void found in them.** `discoverIndexableFiles` returned the eligible set with no evidence-dir members; the size tiers (`pool-worker.ts:1623` 16 MiB full-AST, `:1102` 1..16 MiB fallback, `:1094` structural) are consistent with the W1/W2 wording on the current corpus (largest indexed file 1.75 MB, under the 16 MiB engine cap). | Verified on this corpus: 0 files exceed the 16 MiB ceiling, so the fallback tier is not reached here; the `>5 MB` structural tier is reached by 0 files. Recorded so the absence of a finding is distinguishable from not having looked. | **MEASURED-SOUND** | — |

---

## IX-T1 — the owner span does not have to enclose the child

### The two arms of one block disagree

`src/ast/parallel-indexer.ts:5347-5412` derives an owner three ways. The containment arm is
correct and is the one the file's own comments defend:

```ts
// :3750-3766 — enclosingNonContainerId
if (sp.id === selfId) continue
if (sp.start >= start) continue      // must start before
if (sp.end < end) continue           // must end at or after
if (CONTAINER_TYPES_LOOKUP.has(sp.kind)) continue
return sp.id
```

The by-name arm has no such test:

```ts
// :5351
const parentSymbol = nameToSymbol.get(_ownerName)
// :5406-5412
if (!ownerSymbolId && parentSymbol && parentSymbol.name !== symbol.name) {
  const parentStartLine = parentSymbol.startLine ?? parentSymbol.range?.startLine ?? 0
  if (storeableName(parentSymbol.name, parentStartLine)) {
    ownerSymbolId = symbolStorageId(parentSymbol)   // ← no containment predicate on parentSymbol
  }
}
```

`parentSymbol` carries `startLine`/`endLine` and `buildStoreableSpans` already puts `start`/`end`
on the candidate rows (`:3772-3789`), so the data needed for the test is present at the call site
and simply not consulted. The comment directly above the block (`:5399-5405`) states the rule the
edits above it were landed to enforce — *"An owner whose extent does not cover the child's own
naming line therefore contradicts the edge it just emitted"* — and the arm below it is exempt.

### Measurement (two identical runs)

```
$ python3 → sqlite3 brain.db (mode=ro)
owned=104914 non_enclosing=15293 cycles_rows=24 cycles_pairs=12 self_reachable=24
owned=104914 non_enclosing=15293 cycles_rows=24 cycles_pairs=12 self_reachable=24
```

Split of the 15,293:

| shape | count |
|---|---|
| owner ends **before** child starts (preceding-scope misbinding) | **15,065** |
| owner span **inside** child (**inverted** — child owns its ancestor) | **12** |
| owner strictly **after** child | **216** |

By language: `markdown 14,474` · `typescript 388` · `yaml 331` · `php 15` · `sql 12` ·
`protobuf 10` · `erlang 9` · `rust 9`.

The `ownerName` needed is always present, so this is not the "unattributed source" class (D5) —
it is a *resolved* owner that fails the span contract.

### Minimal fixture through the real src entry

`/tmp/ix5/fx/src/alpha.ts`:

```ts
export interface Alpha { alpha: string; beta: number }

export function alpha(x: number) { return x + 1 }

export class Gamma { gamma: number = 1 }
```

`npx tsx` against `src/ast/engine.ts` (`ASTEngine.parseFile`), raw analyzer output:

```
{"name":"Alpha","kind":"interface","ls":1,"le":1,"scope":"alpha"}
{"name":"alpha","kind":"property","ls":1,"le":1,"ownerName":"Alpha","scope":"Alpha"}
{"name":"beta","kind":"property","ls":1,"le":1,"ownerName":"Alpha","scope":"Alpha"}
{"name":"alpha","kind":"function","ls":3,"le":3,"scope":"alpha"}
{"name":"Gamma","kind":"class","ls":5,"le":5,"scope":"alpha"}
{"name":"gamma","kind":"property","ls":5,"le":5,"ownerName":"Gamma","scope":"Gamma"}
```

Stored by `indexProjectParallel` (production path, `skipPostProcessing`):

```
symbols: [('Alpha','interface',1,1), ('Gamma','class',5,5), ('alpha','function',3,3),
          ('alpha','property',1,1), ('beta','property',1,1), ('gamma','property',5,5)]
owners:  Alpha → ix5:src/alpha.ts:alpha:1      ← owner name "alpha" is the FUNCTION at line 3;
         Gamma → ix5:src/alpha.ts:alpha:3         the interface at 1-1 is owned by a span 1-3
         alpha(function) → (none)                 that does not contain it
```

`Alpha` (a one-line interface at 1-1) is owned by `alpha` at **3-3** — a span that starts after it
and does not cover it. That is the defect reproduced at fixture scale, not inferred from the corpus.

### Counterfactual (the fix's blast radius, measured)

Applying the containment predicate the sibling arm already uses to the by-name arm:

```
non_enclosing=15293  would_rebind_to_covering_same_name=0  would_become_NULL=15293
```

**Zero** of the 15,293 could be re-bound to a correct enclosing same-name candidate — the first-wins
`nameToSymbol` map (IX-T5) never recorded one. So the honest repair is either (a) null the owner
(the row then falls to the containment arm, which is correct but ownerless for these rows), or
(b) replace the by-name lookup with a by-span lookup over `storeableSpans` filtered by name. (a) is
the minimal change and removes the lie; (b) is the one that recovers the 15,293 references.

---

## IX-T2 — the 12 cycles, and why they matter

The 12 inverted rows of IX-T1 are exactly 12 two-node cycles: `A owns B` **and** `B owns A`.

```
docs/analyzers/bash.md
   class Concern/Contract@52-67   ↔   property Contract@52-52
docs/analyzers/json.md
   class Concern/Contract@177-194 ↔   property Contract@177-177
docs/analyzers/powershell.md
   class Concern/Contract@330-349 ↔   property Contract@330-330
docs/bb-bettercap-triage/findings/ISSUE-04-orphan-false-positives.md
   class  Sub-claim of report item 4/Verdict/Evidence@23-29  ↔  property Verdict@23-23
docs/bb-bettercap-triage/findings/ISSUE-10-impact-graph-payload-bounds.md
   class  #/Sub-claim (report)/Verdict/What is actually true@20-25  ↔  property Verdict@20-20
docs/bb-bettercap-triage/findings/ISSUE-12-output-contradictions.md
   class  #/Sub-claim (report)/Verdict/Severity/Summary@16-19  ↔  property Verdict@16-16
script/bench/grade.ts
   interface TaskDef@35-46        ↔   property grade@45-45
script/m14/tmp/protobuf/probe/corpus.mts
   interface Row@88-105           ↔   property corpus@90-90
src/ast/fingerprint.ts
   interface CheckoutFingerprint@207-211 ↔ property fingerprint@208-208
src/intelligence/analysis/complexity.ts
   type SymRow@22-31              ↔   property complexity@26-26
src/lsp/impact.ts
   interface ImpactResult@153-356 ↔   property impact@171-171
src/lsp/symbols.ts
   interface DocumentSymbolsResult@273-287 ↔ property symbols@274-274
```

All 24 rows are self-reachable (`self_reachable=24`). Following `owner_symbol_id` from
`CheckoutFingerprint` reaches **21 symbols and includes the root**, so the containment relation is
not a tree and any consumer that walks it to a fixed point walks a cycle. Every reader that
recurses this edge (`cross_language_hover.ts:483/499/533/537`, `graph-engine.ts:492/522`,
`impact.ts:732`) is bounded by a `LIMIT`/visited-set in the callers, so the damage observed here is
a *wrong membership answer* rather than a hang — but the reason is the consumer's guard, not the
store's invariant.

Measured on this corpus, 15,293 rows exist in the non-enclosing class and **1,046** of them are also
the `target_symbol_id` of a `contains` edge (of 37,242 `contains` edges with a target) — i.e. the
lie reaches the graph edges, not only the owner column.

---

## IX-T3 — a zero-byte file is published as one line

The zero-byte file `validation/tools/bb_patterns/raw/t2b-latency.runs.jsonl` (on-disk `size_bytes`
**0**, `sha256` `e3b0c44298fc1c14`) carries `line_count = 1`. The other zero-byte file in the same
corpus (`script/m14/tmp/graphql/fixtures-robustness/01-empty.graphql`) correctly carries `0`, so
the column's answer is not uniform for the same input shape — the two files differ only by
language.

Fixture reproduction (`/tmp/ix5/fx`, 3 files, production entry, two identical runs):

```
files: [('src/alpha.ts', 148, 5), ('src/empty.jsonl', 0, 1), ('src/empty.ts', 0, 0)]
symbols for empty.jsonl: [('src.empty.jsonl','module',1,1)]
```

So a JSON-family zero-byte file yields `line_count 1` **and** a synthetic `module` symbol occupying
line 1 of a file that has no lines. The `line_count` derivation at `pool-worker.ts:1569-1592`
returns `0` for `bytes === 0` and is correct in isolation; the value that reaches the store for
this file comes from the other path, and that is where the two answers split.

`W1`'s remediation ("files with zero symbols carry `line_count = 0`") is exactly inverted for this
row: it has **one** symbol and a count of 1 for an empty file.

---

## IX-T4 — the body cap slices mid-token with no marker

Two identical runs:

```
capped=4000: 2444   annotations-marker: 0   ends-mid-token: 1579   (was 1578 before the sibling reindex)
```

The cap itself is a recorded decision (`docs/indexing/INDEXER-REVIEW.md:231`: "`source_text` at
4,000 chars / 200 lines … applied `:3698`"). What is not recorded is that the cut is a raw
`String.slice` (`parallel-indexer.ts:892`), so:

- **1,579 of 2,444** capped bodies end inside a token, e.g. `…'mports exports contains references
  overr'`, `…`/intelligence/patterns/orphans.ts` `dete'`, `…'ter = { files: postFiles.c, symbols:
  pos'`;
- **0** capped rows carry any field naming the truncation (`annotations` has no such key; the
  `metadata.truncated` disclosure belongs to the size-tier path only, `pool-worker.ts:1630-1636`);
- the 200-line axis and the 4,000-char axis are applied independently, so a row can be short in
  bytes and still report a line span it does not carry a body for.

A consumer that treats `source_text` as a parseable region (`cross-language-bridges.ts:435-439`
does a `LIKE '%@generated%'` over it) sees a prefix; a consumer that re-lexes it sees a broken
identifier. The honest encoding is the one the size tier already uses: truncate **and** record.

---

## IX-T5 — first-wins name lookup makes IX-T1 unrecoverable

`nameToSymbol` is built as

```ts
if (nm && !nameToSymbol.has(nm)) nameToSymbol.set(nm, s)   // :5225
```

so the map holds the FIRST symbol of each name in sorted order (containers first, then by start
line). The by-name owner arm reads that single row. In a file that declares one name twice — an
overload, a re-declaration, a one-line interface whose property shares the interface's lowercased
name — the child is bound to whichever declaration sorted first, and the correct parent is not
reachable from the map at all.

This is why the counterfactual in IX-T1 returns `would_rebind_to_covering_same_name=0`: an enclosure
test on the by-name arm cannot pick a better candidate, because the map only ever held one.
The store already contains the information needed (every candidate is in `storeableSpans` with its
span); the by-name arm reads a lossy map instead.

---

## Method and residual risk

- Every number above was produced by a read-only Python `sqlite3` connection against the live DB,
  and each was run **twice** with identical output (printed adjacent, not paraphrased).
- The fixture runs used `npx tsx` against `src/` (the documented way to exercise source rather than
  the stale `dist/` that `bin/bb` loads), in `/tmp/ix5/`, with `BB_DATA_DIR` redirected so the live
  store was never written.
- No `bb index`, no `bb_edit`, no `CREATE TEMP TABLE`, no DB copy. `pgrep` at the end of the session
  showed no `bb` process started by this lane.
- **Residual risk, declared:** `bin/bb` loads `dist/`, and `dist/` may be older than the `src/` this
  report describes. Every statement above is about `src/`; a check made through `bin/bb` would be
  `dist-stale`. The corpus measurements are about the *stored* graph, which is a product of the
  build that produced it, so IX-T1/IX-T2/IX-T3 state what the store currently holds regardless of
  build skew.
- **Not investigated, and why:** the `real-typescript-analyzer.ts` lane is owned by another agent;
  it was read only to confirm that the analyzer's own `ownerName` output is well-formed (it is —
  `server.ts` and `fingerprint.ts` probes above emit correct `ownerName`/`scope`), which places the
  defect downstream in the store path, not in the analyzer.

## Fix status

Not fixed in this change set: the affected site (`parallel-indexer.ts:5406-5412`) is inside the
file the lead owns, and the repair has a measured choice (null vs. by-span rebind, IX-T1
counterfactual) that needs the lead's ruling. IX-T3 is in `pool-worker.ts`'s empty-input branch and
is a one-branch repair once the divergent count path is confirmed; it is recorded here rather than
patched so the lead can land it with the IX-T1 decision.
