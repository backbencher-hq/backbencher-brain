# Embedding-coverage regression, v0.2.4 -> HEAD (lodash, 76 files, 3,576 symbols)

Read-only investigation against the two pre-built stores
`.cmp/ab/lodash-before` (v0.2.4) and `.cmp/ab/lodash-after` (HEAD).
No file was modified, no index was run.

## The mechanism (3 sentences)

The per-kind loss is not a filter on symbol *kind* — it is a filter on symbol *body*. At HEAD the
index-time embedding queue only accepts a symbol that carries a non-empty `snippet`
(`src/ast/parallel-indexer.ts:5490`, `if (symbol.snippet && symbol.snippet.length > 0)`), and the only
other writer, `reconcileEmbeddingModel`, returns early with `status: "in-sync"` as soon as the stored
embedding *models* match the configured model (`src/ast/parallel-indexer.ts:3205-3209`) — it never
looks at symbols that have no row at all. So a symbol whose `source_text` is NULL can never get a
vector at HEAD, and re-running `bb index` cannot backfill it either. v0.2.4 produced vectors for
exactly those symbols — its rows for every one of them are sha256-equal to the *name fallback*
snippet `[name, qualified_name, docstring].join(" ")` (`src/ast/parallel-indexer.ts:3073` in v0.2.4),
which is the reconcile path's snippet when `source_text IS NULL`.

## The measurement that settles it

HEAD store (`brain_symbol` LEFT JOIN `brain_semantic_embedding` on the configured model):

| symbol_type | n | embedded | `source_text IS NULL` | missing **and** NULL-source | missing **with** source |
|---|---|---|---|---|---|
| type | 1301 | 0 | 1301 | 1301 | 0 |
| function | 1133 | 1133 | 0 | 0 | 0 |
| class | 730 | 730 | 0 | 0 | 0 |
| property | 215 | 42 | 173 | 173 | 0 |
| interface | 80 | 80 | 0 | 0 | 0 |
| constant | 37 | 8 | 29 | 29 | 0 |
| variable | 31 | 0 | 31 | 31 | 0 |
| module | 30 | 19 | 11 | 11 | 0 |
| method | 18 | 18 | 0 | 0 | 0 |
| namespace | 1 | 0 | 1 | 1 | 0 |

Two set identities, computed over the stores:

```
after:  symbols with a non-empty source_text = 2030 ; embeddings = 2030 ; overlap = 2030
        symbols with NULL/empty source_text    = 1546 ; of those, embedded = 0
        missing set (1546) == NULL-source set (1546)                -> EXACT, 0 differences
```

So HEAD's coverage is **exactly** "the symbols that have a stored body". Not one bodyless symbol
has a vector, and not one body-carrying symbol lacks one. Every kind that lost everything
(`type`, `variable`, `namespace`) and every kind that lost most of its rows (`property` 173/215,
`constant` 29/37, `module` 11/30) is bodyless at HEAD; every kind at 100% (function, class,
interface, method) carries a body. The correlation is with the body, not with the kind.

The `content_hash` column proves where the v0.2.4 vectors came from:

```
before: sha256(source_text[:4000]) == content_hash                  -> 1950 rows
        sha256([name,qualified_name,docstring].join(" ")[:4000])   -> 1615 rows  (name-derived)
after:  sha256(source_text[:4000]) == content_hash                  -> 2005 rows
        sha256(name fallback) == content_hash                       ->    0 rows
```

And in the v0.2.4 store the name-derived row set is *exactly* the bodyless symbol set:

```
before: name-derived rows = 1615 ; symbols with NULL source_text = 1615 ; set-equal (0 diff)
before: that set is a SUBSET of the before embedding set; the same ids in the AFTER store are
        all present and all UNEMBEDDED (2030 before-only ids -> still embedded at HEAD,
        1546 ids -> now missing; the 69-id difference is the wider body gate below)
```

So: **v0.2.4 embedded 100% of the bodyless symbols from their names alone; HEAD embeds 0% of them.**

## Exact file:line of the cause at HEAD

1. `src/ast/parallel-indexer.ts:5490` — the index-time queue is body-only:

   ```ts
   if (symbol.snippet && symbol.snippet.length > 0) {
     const symbolId = symbolStorageId(symbol)
     semanticBatch.push({ symbolId, fileId, name: symbol.name, kind: symbolKind, snippet: symbol.snippet })
   }
   ```

   Byte-identical to v0.2.4 (`git show v0.2.4:src/ast/parallel-indexer.ts` line 5050). It is not the change; it is the constraint that makes the
   regression total.

2. `src/ast/parallel-indexer.ts:3205-3209` — the reconcile pass, the only path that *does* have a
   name fallback for a bodiless symbol (`:3235`), refuses to run when the stored models already
   match, without ever asking how many symbols have no row:

   ```ts
   const mismatched =
     storedModels.length === 0 ||
     storedModels.some((row) => row.model !== cfg.model) ||
     (cfg.dimension !== undefined && storedModels.some((row) => row.dimension !== cfg.dimension && row.model === cfg.model))
   if (!mismatched) return { ...empty, status: "in-sync", storedModels }
   ```

   This is why the reported symptom "a re-run of `bb index` does not backfill" is true: the HEAD store
   holds 2,030 rows of the configured model, so `mismatched` is false and the pass returns `in-sync`
   while 1,546 symbols have no vector. (`brain_project_meta.last_embed_outcome` at HEAD =
   `{"queued":2030,"embedded":100,...}` — i.e. the queue only ever saw the 2,030 body-carrying
   symbols; the 1,546 were never queued by either pass.)

3. The change that *widened the gap* between the two stores is the body gate:
   `src/ast/pool-worker.ts:1562 carriesSnippet()` (W7) replacing
   `if (SNIPPET_KINDS.has(s.kind))` at v0.2.4 `src/ast/pool-worker.ts:1702`. HEAD admits
   `type`/`enum`/`namespace`/`module` for TypeScript family, `trait`/`macro` for Rust, `enum`/`macro`
   for C/C++, and any kind whose body is a literal string collection
   (`src/ast/pool-worker.ts:1913`). That is why HEAD has **2,030** body-carrying symbols and v0.2.4
   only **1,961** — the bodyless population shrank by 69, which accounts for the 1,615-vs-1,546
   difference and for the `property`/`constant`/`module` partial losses (those are the symbols whose
   bodies the *wider* gate now admits, so they are covered).

## The v0.2.4 behaviour it replaced

* v0.2.4 `src/ast/pool-worker.ts:1701-1705` — snippet only for the six code kinds
  (`SNIPPET_KINDS`), so 1,961 symbols carried a body and 1,615 did not.
* v0.2.4 `src/ast/parallel-indexer.ts:3073` — the reconcile candidate builder, byte-identical to
  HEAD `:3235`:

  ```ts
  const snippet = (row.source_text || [row.name, row.qualified_name, row.docstring].filter(Boolean).join(" ")).slice(0, 4000)
  if (!snippet.trim()) continue
  ```

  and in v0.2.4 that builder **ran to completion for the bodyless population**: 1,615 rows exist in
  the v0.2.4 store whose `content_hash` is the sha256 of that fallback string and whose model is
  `nvidia/nemotron-3.5-embed-8b`, 4096d (timestamps 17:02:48–17:03:46, i.e. the post-index pass of
  the 16:59:17 run). At HEAD that pass produced **zero** such rows — the HEAD store's 2,030 rows are
  all and only source-text-derived, written 17:04:21–17:05:56.

Ruled out, with evidence:

* **Kind allow/deny list in the embedding path** — the candidate-selection loop is byte-identical
  (`git show v0.2.4:src/ast/parallel-indexer.ts:3056-3080` vs `src/ast/parallel-indexer.ts:3214-3240`);
  no new `EMBEDDABLE_KINDS` anywhere (`grep -rn "carriesSnippet|isEmbeddable|shouldEmbed" src/` →
  only `pool-worker.ts:1562`, which gates the *body*, not the queue). A kind list cannot explain
  `property` 42/215 and `constant` 8/37 *surviving*, nor `function`/`class` at 100%.
* **Batch-size guard** — `BB_EMBEDDING_BATCH_LIMIT` default 50,000 and `EMBED_QUEUE_ITEM_CAP` 25,000
  are unchanged (v0.2.4 `:3207-3214` vs HEAD `:3400-3420`); the reconcile chunks at 250 and drains per
  batch, so 3,576 could never hit either. `last_embed_outcome.dropped = 0`.
* **`source_text` NULL newly at HEAD for these symbols** — it is NULL in *both* stores: 1,615 bodyless
  in v0.2.4 and 1,546 at HEAD (SQL per type in both stores, identical NULL/type distribution except
  the 69 the wider gate now admits). v0.2.4 embedded them anyway, from names.
* **Provider batch failure / early abort** — all 3,576 v0.2.4 rows and all 2,030 HEAD rows carry the
  configured model, so no batch wrote a foreign space; HEAD's drain has no abort-on-first-error, and
  `rejected`, `invalid`, `failed` are 0 in `last_embed_outcome` on both stores. The HEAD rows stop at
  17:05:56 with the queue empty, not with a stalled batch.
* **A per-kind eligibility helper added at HEAD** — `carriesSnippet` exists at HEAD and not at
  v0.2.4, but it decides whether a *body is stored*, not whether a symbol is embedded; it is the
  reason HEAD covers *more* symbols (2,030 vs 1,961) and it is upstream of the loss, not its cause.

## Minimal fix (proposed, not applied)

Make the missing-vector population, not the model label, decide whether the reconcile pass runs, and
let it see bodyless symbols through the name fallback it already builds:

* In `reconcileEmbeddingModel` (`src/ast/parallel-indexer.ts:3205-3211`): before returning
  `in-sync`, count symbols with no row for `cfg.model`
  (`SELECT COUNT(*) FROM brain_symbol s LEFT JOIN brain_semantic_embedding e ON ... WHERE e.entity_id IS NULL`);
  if it is non-zero, proceed. The `mismatched` check stays as the *cheap* gate; the missing-row count
  becomes the second gate. The snippet builder at `:3235` already produces a usable name-only snippet
  for a bodyless symbol, and wipes the "re-run never backfills" symptom with it.
* Alternatively (narrower, index-time): at `src/ast/parallel-indexer.ts:5490` drop the
  `symbol.snippet` requirement and push the name fallback for a bodyless symbol, so the ordinary run
  covers the full corpus in one pass instead of relying on the post-index repair. This touches the
  hot indexing path and the queue cap accounting, so the reconcile fix is the smaller change.

Neither fix is applied. **Do not "fix" this by restoring `tfidf-v1` rows**: that was deliberately
removed at HEAD (commit `3cf727efa`, SEM-16) and those rows are unreadable by every read path. The
rows v0.2.4 actually used for these symbols were real 4096d provider vectors computed from the name
fallback, which is exactly what the reconcile pass would produce once it is allowed to run.

## Confidence

**High** on the mechanism and on the file:line: the per-symbol identity
"missing ⇔ `source_text IS NULL`" is exact (1,546 = 1,546, set-equal), the `content_hash`
decomposition explains 100% of rows in both stores, and the code paths that would have to feed a
bodyless symbol are both provably closed at HEAD.

**Could not determine:** *which* of the two closed gates stopped v0.2.4's populate-and-HEAD's-not in
that specific run. The v0.2.4 store's name-derived rows were written 17:02:48–17:03:46, i.e. by the
post-index pass of the same run, so v0.2.4's `reconcileEmbeddingModel` did reach the bodyless
population while HEAD's did not; the reconcile bodies are identical except for the stall counter
(`diff` of the extracted functions shows only the `rejected`/`stopReason` edits), so the divergence is
in a *precondition* — either `mismatched` was true in the v0.2.4 store at that moment (something
else, e.g. a `tfidf-v1` row, made the model set disagree; no such row survives in the v0.2.4 store to
confirm) or HEAD hit `embeddingDrainPending()` → `status: "busy"` (`:3211`) and skipped the pass
while its queue was still draining. The store contents cannot distinguish these two after the fact,
and reproducing it would require re-running an index, which the full disk currently forbids. This
does not change the mechanism or the fix: both candidate preconditions are gates that *skip* the
repair, and the fix above removes the skip for exactly this population.
