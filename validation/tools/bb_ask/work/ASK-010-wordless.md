# ASK-010 — a wordless query must return a declared absence

**Owner:** ask4 · **Date:** 2026-12-09 · **Sev:** medium · **Status:** FIXED & VERIFIED

---

## The defect

A query containing no words — `!!!`, `...`, `???`, `🔥🔥` — was answered with **confident
"Closest matches"**. It cannot be: a query with no letters or digits contributes no term, so it
cannot have a content match.

The rows came from the lexical engines' **phrase phase**, which treats the whole query as a literal
substring needle. `!!!` matched inside docstrings and source bodies. Measured on SampleApp before
the fix:

| query | `totalMatches` before | what it returned |
|---|---:|---|
| `!!!` | **4** | `[function] code_block` in `.copilot-tools/m24_2895/2895_evidence.md` and two siblings |
| `...` | **2,558** | the same class of empty markdown code fences |

The answer framed these as *"Closest matches from the AST index for your query (search results, not a
verified answer)"* with `confidence: 0.2 (declared floor)` — a ranked-looking list answering a
question nobody asked. Contrast: whitespace-only `"   "` was already handled correctly
(`returned=0`), so the absence path existed and simply was not reached for punctuation.

## The fix

`src/intelligence/search/quick-answer.ts` — one guard, placed before **every** route (aggregate,
semantic, lexical), because the failure was not specific to one route:

```ts
if (!hasLetterOrDigit(query)) { … declared absence … }
```

`hasLetterOrDigit` walks the string comparing `toLowerCase()` against `toUpperCase()` (a cased
character is a letter) and range-checks `0`–`9` (a digit). No regex — §0.7 — and Unicode-aware
because both case mappings are.

### Why not `tokenizeForEmbedding(query).length === 0`

Measured, and it is why the obvious implementation would have been a **second defect**:

| query | `tokenizeForEmbedding` |
|---|---|
| `!!!` `...` `???` `🔥🔥` | `[]` |
| **`a`** | **`[]`** |
| `ab` | `["ab"]` |

The shared tokenizer drops single-character terms. A one-letter *symbol name* (`a` is a real symbol
on this corpus — 125 matches) is a legitimate query, so keying the absence on the tokenizer would
declare "no content" for a query that **does** contain content. The honest test is the presence of a
letter or digit, not the tokenizer's minimum length.

## Verification through the real handler

`npx tsx src/cli/index.ts tool bb_ask --dir <corpus-root>/SampleApp`, `BB_NO_AUTO_REFRESH=1`.

**GREEN — wordless queries now declare absence:**

```
=== !!! ===
answer: I can't answer this: the query "!!!" contains no words — no letters or digits — so there is
        nothing to match against any symbol name, docstring or source body. …
confidence: 0 (no answer was derived)
[bounds: returned=0, totalMatches=0, truncated=false]
[provenance: unknown via quick-answer@intelligence (none); unknowns: The query has no letters or
             digits, so it contributes no term and cannot have a content match. …]

=== ... ===       (identical shape — was totalMatches=2558)
=== 🔥🔥 ===     (identical shape)
```

**Negative controls — real queries are untouched:**

| query | result after the fix | must not regress |
|---|---|---|
| `a` | `returned=2, totalMatches=125` | single-letter symbol name still searches |
| `ab` | `returned=1, totalMatches=1` | ✓ |
| `fff` | `returned=2, totalMatches=15` | ✓ |
| `wallet` | `Exact name match in the AST index (\`wallet\`, a property)`, `returned=2` | exact-name route intact |
| `"   "` | already correct before the change | unchanged |

`npx tsc --noEmit` → **exit 0**.

Gates: `verify-ask-contract`, `verify-ask-honesty`, `verify-ask-provenance`,
`verify-ask-discrimination-declared` — results recorded in the ledger row.

## The mirror rule (§0.8b) — every representation corrected

The defect had two halves and both are fixed, not just the prose:

- **text** — the answer no longer says "Closest matches"; it says it cannot answer and why;
- **facts** — `bounds.totalMatches=0`, `returned=0`, `confidence=0`, `confidenceKind: "none"`,
  `route: "none"`, and `provenance.unknowns` carries the cause. Before: `totalMatches=4`/`2558`
  with a `0.2` declared-floor confidence. No machine-readable field still claims matches exist.
