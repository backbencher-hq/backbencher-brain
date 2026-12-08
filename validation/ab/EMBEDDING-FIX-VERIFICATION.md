# EMBEDDING COST FIX — what shipped, and how it was verified

**2026-12-07.** Two fixes to embedding cost, both verified against the real 420,675-symbol store
and both guarded by a gate that was FALSIFIED before being trusted.

The owner's constraint was explicit: *"verify, so that we dont loose any important
thing/symbols/not being embedded"*. Coverage is therefore treated as a hard invariant, not a
metric to trade.

---

## 1. The policy — identity-shaped text

`buildEmbeddingText()` in `src/ast/parallel-indexer.ts`, used at BOTH embedding sites (the reconcile
path and the indexing path):

| symbol population | text embedded |
|---|---|
| structural-key languages (`json`, `yaml`, `markdown`, `sql`, `graphql`, `xml`, `csv`, `ini`, `toml`) | `name` only |
| data members (`property`, `constant`, `variable`, `enum_member`, `field`) | `name` + `docstring` |
| everything else (code) | `name` + `docstring` + first 300 chars of source |

The function is **TOTAL**: `name → qualified_name → kind → "symbol"`. It cannot return an empty
string, so coverage is a property of the function rather than of the data happening to be
well-formed.

## 2. The dedupe — one input per distinct text

A run-scoped, byte-bounded map (`BB_EMBEDDING_RUN_CACHE_MAX_BYTES`, default 64 MiB, 0 disables)
sends each distinct text once and copies the vector. Space-guarded (`model|baseURL`): a model or
endpoint switch clears the map rather than answering across spaces. Counted separately from the
in-batch pass, with `symbols = sent + inBatch + runHits` reported so the conservation is checkable.

## 3. Measured result on the real store (420,675 symbols)

| metric | before | after |
|---|---:|---:|
| symbols | 420,675 | **420,675** (0 lost) |
| rows with embedding text | 420,675 | **420,675 = 100% coverage** |
| empty text | 0 | **0** |
| **symbols whose text lacked their OWN NAME** | **34,944 (8.3%)** | **0** |
| distinct texts | 268,786 | **76,719** |
| tokens (distinct) | 16.13M | **2.67M** |
| **token reduction** | — | **6.0x** |
| cold bootstrap floor at 100k tok/min | 2.69 h | **0.45 h** |
| typical 10-file commit | ~16 s | **~16 s** (unchanged; only changed symbols embed) |

### The own-name finding

The old text was `source_text || [name, qualified_name, docstring].join(" ")`, so `source_text`
**won outright**. A JSON key whose `source_text` is the enclosing object, or a Markdown cell whose
`source_text` is the whole table row, produced a vector that never mentioned the symbol. The row was
counted as covered and was useless for retrieval — the worst combination, because the coverage
total looked healthy. Fixed by always prefixing the name.

## 4. Coverage defect found and fixed on the way

The parse-time enqueue guarded on `symbol.snippet.length > 0`, so a symbol whose analyzer attached
no snippet was **never queued** — not deferred, not retried, never reported. The gate caught it
immediately: 11 of 14 fixture symbols covered, and the three missing were exactly the members that
carry no body (a property, a getter, a constant).

This is AB-1's second half. On the live store it is the 1,546-of-3,576 population.

## 5. The two gates

### `script/xl/verify-embedding-coverage.mts` — 16 checks
Hermetic loopback provider (the lifecycle harness deliberately scrubs `BB_EMBEDDING_*`, so the gate
brings its own provider and needs no network or key).

Asserts: every symbol has a row · no empty/zero-length vector · `content_hash` on every row · two
same-text symbols each keep their OWN row and share a byte-identical vector · json symbols covered ·
own name retained across seven builder cases · `buildEmbeddingText({})` is non-empty.

**Falsified:** reinstating the original body-less-symbol guard made it fail with exactly
`seq / nextSeq / MAX_RETRIES uncovered`, then pass on restore.

### `script/xl/verify-embedding-dedupe.mts` — 12 checks
Counting loopback provider that records every input it is asked to embed.

Asserts: coverage intact · provider inputs < symbol count (19 / 33) · each distinct text sent once ·
same-name symbols share a byte-identical vector · **a second call for the same texts sends ZERO
inputs**.

**Falsified:** disabling the run map made exactly the two cross-call checks fail while the in-batch
ones still passed. That result is why those checks exist — an earlier version of this gate passed
with the run map entirely disabled, proving only the in-batch path.

Both gates are wired into `npm run test:xl`.

## 6. Gate state

| gate | result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `verify-engine-dist-parity` | PASS 12/12 |
| `npm run test:xl` | exit 0 — embedding-coverage 16/16, embedding-dedupe 12/12 |

## 7. What this does NOT claim

- **Full bodies are no longer in vectors.** A search for an exact phrase inside a body relies on
  `bb_search` (FTS), not semantic. That is the correct division of labour, but it IS a behaviour
  change and belongs in the release notes.
- **The reference store is mid-backfill**, so its `brain_semantic_embedding` rows do not yet
  reflect the new policy. The coverage claims above are about the text builder over all 420,675
  symbol rows and the gate's own fresh index, not about the half-filled store.
- **300 chars** for code bodies is a tuning constant (`EMBED_CODE_SOURCE_CHARS`). 200 would cost
  2.08M vs 2.67M tokens (~28% less); 300 was chosen to keep more body signal.
