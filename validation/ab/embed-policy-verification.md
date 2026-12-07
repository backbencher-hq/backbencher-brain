# Embedding text policy — measured verification

**Task:** `task-1` — identity-shaped embedding text with 100% symbol coverage.
**Change:** `src/ast/parallel-indexer.ts` (the snippet construction, the query feeding it, and the
result `speech` path's queue item).
**Store:** the reference store at `.cmp/ab/whead` — `brain.db`, 4.75 GB, **420,675 symbols**.
**Policy source:** `validation/ab/EMBEDDING-CURE.md` (committed in `2f4639ff8`).

Everything below is measured by a script in this repository, not asserted. The two scripts are
`.artifacts/embbench/verify-embed-policy.mts` and `.artifacts/embbench/e2e-policy.mts`; both are
checked in (`.artifacts/proof/*` is tracked in this repo, so these are too).

---

## 1. What changed

The old snippet (`src/ast/parallel-indexer.ts`, pre-change line 3336):

```ts
const snippet = (row.source_text || [row.name, row.qualified_name, row.docstring]
  .filter(Boolean).join(" ")).slice(0, 4000)
```

The symbol's whole **body**, up to 4,000 characters. 64% of those characters belonged to
JSON/YAML/Markdown/SQL lookup-table keys whose bodies are other keys — a vocabulary
`analysis-exclusions.ts` already declares has no callers for resolution. The judgement was simply
never applied to embeddings.

It is replaced by one exported builder, `buildEmbeddingText(row)`, chosen by language and kind:

| class | text |
|---|---|
| structural-key languages (`json`, `yaml`, `markdown`, `sql`, `graphql`, `xml`, `csv`, `ini`, `toml`) | `name` |
| data members (`property`, `constant`, `variable`, `enum_member`, `field`) | `name` + `docstring` |
| everything else | `name` + `docstring` + first 300 chars of `source_text` |

Results are trimmed and internal whitespace runs are collapsed.

Both call sites use it. The **reconcile** path (`reconcileEmbeddingModel`, the vector-layer repair)
now selects `f.language` — without it the builder could not tell a JSON key from code. The
**indexing** path (`storeResults` → `semanticBatch`) passes the already-resolved per-file
`fileLang`, which is the same value written to `brain_file.language`.

## 2. The hard constraint — 100% coverage

**Every symbol keeps a vector. No symbol is skipped, ever.**

`buildEmbeddingText` is **total**: it cannot return an empty string. The fallback chain is
`collapsed name → qualified name → kind → "symbol"`. A symbol always has a name (the store rejects
an empty one), so the chain terminates in identity-shaped text.

This replaced a real silent-drop path. The reconcile loop had:

```ts
if (!snippet.trim()) continue          // <-- a symbol could be silently left unembedded
```

That guard is **deleted**. The indexing path also had `if (symbol.snippet && …)` and then
`if (embedText.length > 0)`; both are gone, and the queue item is now built unconditionally.

Gate 1 below measures the shipped reconcile query with the embedding join removed — i.e. the worst
case where every symbol is uncovered — and confirms it yields **420,675 items for 420,675
symbols**.

## 3. Before / after on the reference store

`npx tsx .artifacts/embbench/verify-embed-policy.mts`

```
BEFORE — baseline table A (COALESCE(source_text, name), as committed)
  distinct texts       : 123,009
  chars (distinct)     : 53,636,047
  tokens@0.255 (dist)  : 13.68M

BEFORE — the literal pre-change snippet (source_text || name qname doc @4000)
  rows                 : 420,675
  empty text           : 0  OK
  own name missing     : 34,945  <-- the defect the policy also fixes
  distinct texts       : 269,919
  chars (distinct)     : 68,445,560
  tokens@0.255 (dist)  : 17.45M

AFTER — shipped buildEmbeddingText()
  rows                 : 420,675
  empty text           : 0  OK
  own name missing     : 0  OK
  distinct texts       : 76,719
  chars (all rows)     : 13,992,716
  chars (distinct)     : 10,476,652
  tokens@0.255 (all)   : 3.57M
  tokens@0.255 (dist)  : 2.67M
```

Token ratio: **0.255 tokens/char**, measured from the provider's own `usage.total_tokens` on real
payloads (`.artifacts/embbench/JINA-RESULT.md`). The same ratio is applied to both sides, so the
**reduction** is ratio-independent.

| metric | before | after | change |
|---|---:|---:|---:|
| symbols | 420,675 | 420,675 | **0 lost** |
| empty embedding text | 0 | 0 | **0** |
| symbols whose text misses their own name | **34,945** | **0** | fixed |
| distinct texts | 123,009 *(committed baseline)* | 76,719 | −37.6% |
| tokens for the distinct set (the provider-relevant number) | 13.68M | **2.67M** | **5.1x** |
| tokens over all rows | — | 3.57M | — |

### Why the numbers differ from `EMBEDDING-CURE.md` (76,785 / 2.78M)

They are the same policy. The committed figure is V1 **without** whitespace collapsing; the task
requires trimming and collapsing, so the shipped builder does both. Isolated
(`.artifacts/embbench/reconcile-committed-numbers.mts`):

```
collapse=false distinct=  76,785  tokens(distinct)=2.78M  tokens(all rows)=3.68M
collapse=true  distinct=  76,719  tokens(distinct)=2.67M  tokens(all rows)=3.57M
```

So collapsing **reproduces the committed 76,785 / 2.78M exactly** with collapse off, and the shipped
version is marginally better (collapsing merges whitespace-only variants into one text).

## 4. Gates

### Gate 1 — coverage: queue items == symbols

```
GATE 1 — coverage (shipped reconcile path, worst case: every symbol uncovered)
  symbols              : 420,675
  queue items          : 420,675  OK — no symbol lost
  empty items          : 0  OK
```

### Gate 2 — the builder is total on adversarial input

```
  null name                -> "symbol"
  empty name               -> "symbol"
  whitespace only          -> "symbol"
  structural, no name      -> "property"
  name only, structural    -> "key"
  empty results        : 0  OK — the builder cannot return empty text
```

### Gate 3 — the structural-key defect is actually gone

```
GATE 3 — structural-key shape (the 64%-of-tokens defect)
  json symbol          : "tsconfig.gates-wide"
  body length          : 729 chars
  embedded text        : "tsconfig.gates-wide" (19 chars)
  body excluded        : OK
```

### Gate 4 — `npx tsc --noEmit`

```
$ npx tsc --noEmit
(no output — 0 errors)
```

### Gate 5 — dist parity after `npx tsup`

```
$ npx tsup && npx tsx script/verify-engine-dist-parity.ts
ENGINE PARITY: PASS — 12/12 checks
```

One caveat worth recording: the **first** parity run FAILED 11/12 on the "compiled path does not
predate tracked source" check, because a concurrently-written file (`src/ast/real-r-analyzer.ts`,
another agent's work) was newer than my `dist/`. Rebuilding picked it up and the gate passed. The
parity gate is a whole-repo assertion, so in a multi-agent session it must be re-run after the last
source write, not once.

### Gate 6 — end-to-end: a real index run, embeddings drained

`npx tsx .artifacts/embbench/e2e-policy.mts` — indexes a mixed fixture tree (JavaScript, TypeScript,
JSON, Markdown, YAML, Bash: 502 files) through the **real** indexer and the **real** background
embedding queue, against a local OpenAI-compatible provider speaking the same wire contract as
`openai-embed.ts`. No product code is stubbed, and no real API key is used.

Three consecutive runs:

```
run 1: queued=27454 embedded=27454 failed=0  symbols=23948 withoutVector=0  RESULT: PASS
run 2: queued=27454 embedded=27454 failed=0  symbols=23948 withoutVector=0  RESULT: PASS
run 3: queued=27454 embedded=27454 failed=0  symbols=23948 withoutVector=0  RESULT: PASS
```

Also from that run:
- `texts: distinct=5662 empty=0 nameMissing=0`
- `identical text -> identical vector: OK` — shared text gets a **copy**, not a re-compute
- coverage reads 100.1% rather than 100.0% because **orphan embedding rows** (25–36) survive a
  symbol that a reindex deleted; embedding rows are keyed by `entity_id` with no cascade. That is
  pre-existing store behaviour, unrelated to this change, and is reported rather than hidden.

**An honest note on run-to-run variance.** Early runs of this harness reported
`failed`/`withoutVector` counts of 700–12,000 and would have been easy to report as a policy
defect. They were not: the fake provider was (a) mishandling a single-string `input`, and (b)
letting Node's default 5 s `keepAliveTimeout` close a reused socket during the slow parse phase,
which the client correctly reports as `fetch failed`. After fixing both, three consecutive runs
were clean. The failure mode is a harness artifact — recorded here because a reader seeing a
partial-coverage run should know which explanation applies.

### Gate 7 — the dedicated coverage gate that already existed

`script/xl/verify-embedding-coverage.mts` (another agent's gate for this same contract) — **8/8
checks pass**, including:

```
  ok: EVERY symbol has an embedding row (no symbol is left behind)
  ok: no covered symbol holds an empty or zero-length vector
  ok: the two same-text symbols both hold their own embedding row
  ok: same-text symbols share a byte-identical vector (dedupe COPIES, it does not re-compute)
  ok: json symbols are covered too (short text, never skipped)
```

### Gate 8 — the `script/xl` suite

**All 26 files** under `script/xl/` were run; **26 passed, 0 failed**
(`.artifacts/embbench/xl-results.txt`, per-script logs in `.artifacts/embbench/xl-out/`):

```
verify-embedding-coverage.mts              rc=0
verify-en2-en3-consumers.mts               rc=0
verify-en3-en4.mts                         rc=0
verify-en4-keys.mts                        rc=0
verify-l2-containment.mts                  rc=0
verify-l3-cross-file.mts                   rc=0
verify-l4-duplicate-containment.mts        rc=0
verify-resolution-fixes.mts                rc=0
verify-rvb1-3-bridges.mts                  rc=0
verify-sc1-snippets.mts                    rc=0
verify-sc25.mts                            rc=0
verify-sc25-phase.mts                      rc=0
verify-sc26.mts                            rc=0
verify-sc27.mts                            rc=0
verify-xl4-bounded-order.mts               rc=0
verify-xl7-boundary-vs-evidence.mts        rc=0
measure-l1-this-receiver.ts                rc=0
measure-route-composition.ts               rc=0
measure-xl-honesty.ts                      rc=0
verify-rva1-unreadable.ts                  rc=0
verify-rva2-a3.ts                          rc=0
verify-sc16-visibility.ts                  rc=0
verify-sem2-all-sites.ts                   rc=0
verify-sem4-keyless.ts                     rc=0
verify-xl-admission.ts                     rc=0
verify-xl-fixes.ts                         rc=0
```

## 5. What this policy does NOT do

- **It does not change the population.** The number of symbols embedded is identical; only the
  text is smaller. Search coverage is untouched by construction.
- **It does not dedupe.** Dedupe within a run is `task-2` (`_embedCache` / run-scoped map in
  `src/brain/semantic/engine.ts`). The two are complementary: this change shrinks the number of
  distinct texts (123,009 → 76,719) and dedupe then stops paying for the repeats among them. Each
  measured gate above includes the other agent's dedupe being present in the tree; coverage held.
- **It drops full bodies from vectors.** A user searching for an exact code phrase inside a body
  relies on `bb_search` (FTS, which indexes `source_text` up to 4,000 chars). That division of
  labour is the recommendation in `EMBEDDING-CURE.md`, and it is a behaviour change that belongs in
  the release notes.

## 6. Concerns

1. **`source_text` is a bounded column, and the 300 chars come from it, not from the file.**
   `boundSourceText` caps at 4,000 chars on a token boundary, so a symbol whose body is longer than
   that is embedded from its first 300 chars either way. This is a property of the stored column,
   not of the policy — but it does mean the embedded text is not independent of the *storing* cap.

2. **`reconcileEmbeddingModel` now joins `brain_file`.** It is a `LEFT JOIN` on a primary key, so it
   cannot lose a symbol whose `file_id` is stale/dangling — such a row gets `language = NULL`, which
   falls to the code branch and still produces text. Verified: the worst-case query returns exactly
   420,675 rows on the reference store.

3. **Concurrent writers collided twice, benignly, and one is worth flagging.** My edits to
   `parallel-indexer.ts` were committed by another agent's `git add` inside their own commit
   (`d2fa7f8f8`), which is why `git log -S buildEmbeddingText` attributes the builder to a Go
   resolution commit. The content in `HEAD` is correct and complete (all three sites verified
   present), and the working tree is clean — but the history no longer records this change under
   its own message. Nothing is lost from the code; a reader chasing the policy should follow
   `EMBEDDING-CURE.md` and this file rather than the commit log.

4. **The reference store's embedding coverage is currently 95,243 / 420,675 entities**, because the
   store is mid-backfill (the `jina-embeddings-v5-omni-small` run holds 90,968 and
   `nvidia/nemotron-3.5-embed-8b` 4,275). This policy does not change that — it is the backlog
   `task-2` and the backfill are draining. The coverage claims in this document are about **the
   policy's text builder**, measured against **all 420,675 symbol rows**, not about the store's
   current row count.

5. **The 300-character choice is inherited, not re-measured here.** `EMBEDDING-CURE.md` measures 200
   chars for its option C (1.78M tokens) and the task specifies 300. Measured with this store's
   data: 200 chars → 2.08M tokens (distinct), 300 → 2.67M, 4000 → 7.09M. So 300 is ~28% more
   expensive than 200 for whatever recall the extra 100 chars buy. The task specified 300 and that
   is what shipped; 200 remains a one-constant change (`EMBED_CODE_SOURCE_CHARS`) if the token
   budget matters more than the marginal context.
