# LSP ↔ analyzer/tool coupling audit

**Question this answers:** if the analyzer and MCP-tool lanes keep changing every day, will the
LSP/editor lane ever have to be changed again to keep up?

**Answer:** no, for every surface except the ones named below — and those now fail CI instead of
failing silently.

Gate: `script/m65/verify-vocabulary-drift.ts`, wired into `npm run verify`.
Status: **VERIFIED 22/22**, six legs each proved by a killing mutation.

---

## The measured basis

Today's churn (24h) vs. what the LSP actually depends on:

| surface | churn | coupling |
|---|---|---|
| `src/lsp/` itself | **0 commits** out of 98 | — |
| `src/ast/` (the analyzer lane) | 31 files, 570 commits / 30d | none directly |
| DB schema (`src/storage/`) | **0 commits / 30d** | stable |
| Tables the LSP reads | 4 (`brain_symbol`, `brain_file`, `brain_relationship`, `brain_annotation`) | via SQL only |
| Modules the LSP imports | 14, of which `line-address.ts` and `language-detection.ts` have **0** commits / 30d | 39 commits total / 30d |

The LSP reads the **index**, not the analyzers. Better binding = better IDE with no LSP change.
That is the whole reason analyzer work is independent.

## Every enumerated vocabulary, and its state

| vocabulary | owner | checked by | coupling risk |
|---|---|---|---|
| relationship kinds | `src/lsp/rich_hover.ts` (`CANONICAL_RELATIONSHIP_KINDS`, `verbFor`) | **D1 + D5** (enum and store) | was **silent** — new kind = counted but unrendered |
| symbol types → LSP SymbolKind | `src/lsp/call_hierarchy.ts` (`KIND_MAP`) | **D2 + D5** (enum and store) | was **silent** — 90,142 symbols reported as "Module" |
| evidence tiers | `src/lsp/evidence_tier.ts` | **D3** + existing T5 gate | already gated |
| evidence_class (store labels) | — | **D5** | **safe by construction**: `classifyTier` gates on `isDeclaredTier` and falls through to the row's kind; an unknown label can never be returned as a tier |
| launch languages → VS Code ids | `src/lsp/launch_languages.ts` + `ide/vscode/src/extension.ts` | **D4** + `verify-extension-skeleton` E1 + the extension build's activation drift check | already gated |
| DB schema | `src/storage/` | no gate, **0 commits / 30d** | not a live risk; would show up as a query error, not silent wrongness |
| `bridge_mechanism` → tier | `mechanismTier` in `evidence_tier.ts` | **D5 (checked, vacuously clean)** | **not live**: this index stores **0** non-null `bridge_mechanism` values. If a lane starts writing one, `mechanismTier` returns `null` and the row falls through to `bindingBasis`/kind — the same safe-by-construction path as `evidence_class`. Worth a D5 leg the day the column is populated. |

## What was actually wrong (found while building this gate)

1. **Relationship kinds (the exception the user named).** A kind the analyzer enum gained but
   `CANONICAL_RELATIONSHIP_KINDS` had not was **counted as a usage** by `usageSitesOf` (open test:
   "not a declaration") while rendering **no group and no verb** (`connectedGroups` needs
   `verbFor`, a closed table). The card would say "1 stored reference" beside an empty connected
   list — the same count/render contradiction already fixed as C5/B2. **No gate noticed.**

2. **Symbol types (found during this audit — 90,142 symbols).** `KIND_MAP` had 12 entries; the
   store holds 18 types. Six had no entry and fell silently to the declared fallback
   `2` ("Module"):

   | type | rows |
   |---|---|
   | `constant` | 76,427 |
   | `type` | 13,408 |
   | `enum_member` | 228 |
   | `namespace` | 73 |
   | `impl` | 5 |
   | `mixin` | 1 |
   | **total** | **90,142** |

   All six are now mapped. `module` was also made **explicit** — it was correct only by accident
   of the fallback being `2`, and accidental correctness is one edit from being a lie.

## The six legs and their killing mutations

| leg | plant | result |
|---|---|---|
| D1 analyzer enum ⊆ canonical | `BindsTo = "binds_to"` in `src/ast/types.ts` | **RED**, names the fix |
| D1 every canonical kind has both verbs | `uses` incoming → null | **RED** ("counted but renders nothing") |
| D2/D5 symbol types all mapped | delete `constant` from `KIND_MAP` | **RED**, names 76,427 affected rows |
| D3 tiers match the core mirror | add `"speculative"` to `EVIDENCE_TIERS` | **RED** |
| D4 launch languages all have ids | add `"cobol"` to `LAUNCH_LANGUAGES` | **RED** |
| D5 unknown evidence_class never claims a tier | `if (stored !== null) return stored` | **RED**, names all six offending labels |

## End-to-end proof (the user's actual scenario)

The legs above prove the *predicates*. This proves the *pipeline*:

1. Built a real `.bb-data/projects/<hash>/brain.db` containing one relationship row of kind
   `binds_to` — a kind an analyzer might add tomorrow.
2. Ran the gate with `BB_DATA_DIR` pointed at it: **exit 1**, message
   `"binds_to" (1 rows) across 1 stored rows cannot be rendered — add "binds_to" to
   CANONICAL_RELATIONSHIP_KINDS and give it a verb in BOTH directions in src/lsp/rich_hover.ts`.
3. Ran it against the real index: **exit 0**.

So a novel stored kind genuinely fails the build, with the exact file and line to change.

## What this does and does not promise

**Promises:** an analyzer or tool change that introduces a vocabulary value the LSP cannot render
**fails `npm run verify`** with a message naming the file, the value and the fix. You will learn
from CI, not from a user report.

**Does not promise:** that no LSP change will ever be *needed*. Two things still reach the LSP by
design:

- **A genuinely new relationship kind or symbol type** — the gate fails, and someone adds one line
  plus a verb. That is now a 2-minute CI-driven task, not an investigation.
- **A change to how a contract field is shaped** (e.g. `GraphEdge` in
  `src/intelligence/contracts.ts`) — TypeScript catches this at build time, which is the correct
  gate for it.

**Absence is declared, not assumed:** when no index is readable, D5 prints
`DECLARED ABSENT` rather than passing silently. A gate that cannot measure must say so.
