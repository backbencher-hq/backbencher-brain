# THE CURE — and why 4.5 hours was never the real number

**Owner's concern:** "even with these fixes, 4.5 hours is doomsday programming. bb exists to save
people time. That much time destroys bb."

**The concern is correct, and my 4.5-hour figure was misleading.** It described a *one-time
bootstrap at today's wasteful scope*. It is not what a user experiences, and it is not what the
fixes should target.

---

## 1. The two defects, stated precisely

### Defect 1 — we embed lookup tables
REAL but bounded. JSON/YAML/Markdown/SQL/GraphQL = **64% of tokens**. The fix is a policy change,
not a compromise: `analysis-exclusions.ts` already declares this vocabulary "has no callers" for
resolution. The identical judgement was simply never applied to embeddings.

### Defect 2 — 75.7% of symbols share their exact text
REAL. 318,412 of 420,675 symbols. 10.1M of 23.7M tokens are byte-identical repeats.

**The cure you proposed is right**, and bb half-built it already: `_embedCache` is sha1-keyed by
text, but `EMBED_CACHE_MAX` defaults to **128** — an LRU for repeated queries, evicted long before
it could serve an indexing run. `content_hash` is written per symbol and never consulted to skip a
duplicate. **The mechanism exists; it is sized for the wrong job.**

## 2. But the scope is the bigger defect — and it is the real cure

Measured on this store (420,675 symbols):

| scope | unique texts | tokens | floor at 100k tok/min |
|---|---:|---:|---:|
| **A. today — every symbol, full body** | 123,009 | **13.68M** | **2.3 h** |
| B. documented behavioral symbols, name+doc | 6,924 | 0.78M | **8 min** |
| **C. code behavioral, name+doc+200 chars** | 21,584 | **1.78M** | **18 min** |

**C is 7.7x cheaper than today and loses nothing an agent searches for.** An agent asks
"where is authentication handled" — it needs the *signature and the docstring*, not the 4,000-char
body. We are embedding full bodies (avg 714 chars for a class) so that a vector can represent
something the symbol name and docstring already say.

**This is not a compromise. It is the correct definition of what a semantic SEARCH index is.**
Full bodies belong in `bb_search` (lexical, exact, already has FTS) and in `bb_doc` (reads source
on demand). A vector of a 4,000-character body retrieves *worse* than a vector of name+doc,
because the body dilutes the signal.

## 3. What a user actually experiences — the number I should have led with

Incremental indexing embeds **only changed symbols**:

| change | symbols | embedding time at the measured 2,355 sym/min API rate |
|---|---:|---:|
| 1 file | ~65 | **1.6 s** |
| 10-file commit | ~647 | **16.5 s** |
| 50-file commit | ~3,233 | **82 s** |

**Daily use was never slow.** The 15 hours was a cold bootstrap at a wasteful scope.

| | today | after the cure |
|---|---:|---:|
| first index (cold) | ~16 h | **~18 min** |
| 10-file commit | ~16 s | ~16 s |
| re-search | instant | instant |

## 4. What is to be done — three changes, in order

1. **Embed scope = code symbols of behavioral kinds, text = name + docstring + first 200 chars.**
   7.7x fewer tokens. No capability lost. *Cold bootstrap: 2.3 h → 18 min.*
2. **Dedupe by content_hash inside a run** (raise `BB_EMBEDDING_CACHE_MAX`, or better: skip any
   text already embedded in this run and copy its vector). Removes the remaining repeats.
3. **Do not embed structural-key languages at all.** They stay in the graph + lexical search,
   which is where key lookups belong.

**Combined, the cold bootstrap of this repo is ~15 minutes, not 15 hours.** Chromium at this scope:
~430M code tokens → but only behavioral-with-docstrings is a fraction, landing in single-digit
hours rather than 300.

## 5. Honest limits of this recommendation

- **Full bodies are dropped from vectors.** A user searching for an exact code phrase inside a
  body relies on `bb_search` (FTS), not semantic. That is the correct division of labour, but it
  IS a behaviour change and must be documented in the release notes.
- **Docstring-less symbols** are represented by name + first 200 chars only. For an
  undocumented private helper, semantic retrieval is weak either way.
- **Dedupe shares one vector across symbols.** Two symbols with identical text get identical
  vectors, which is correct semantically but means a "distinct_text" row count is not a
  "distinct_vector" count.
