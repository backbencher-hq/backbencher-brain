# Markdown lane — how 461 referential edges bind to 277, and why the other 184 must not

Measured on the live store `1d3d57103be91b8f9716d70199fe28a3f39245d9` (read-only,
`mode=ro&immutable=1`), whole population, before and after. This document records the
finding, not the work order.

## (a) What the 461 are

Every markdown `uses` + `references` row, split by what it names — a fact about the store,
not a guess about the analyzer:

| class | n | what it is |
|---|---:|---|
| link to a file **this project published** | 224 | `[x](./other.md)` → `docs/other.md`, `SECURITY.md`. The analyzer already emits the resolved repo-relative spelling. |
| link to a **same-document heading** | 56 | `#install` resolved to a heading its own file declares, emitted as that heading's published name. |
| **broken link** — no such file | 122 | Names a path nothing in this project holds (`validation/m28/results/U1.json`, `../../reviews/...`). |
| **declared external** (`https:`, `mailto:`) | 55 | Proven external by the analyzer. Owned by the central `isExternal` → `isExternalTarget` promotion. |
| **subprocess bridge** literal | 3 | `bridgeEvidence.invokedLiteral` names a file; a bridge, not a link. |
| **coincidental name** in another file | 2 | `fsharp.md` from a `*lane-notes.md` equals a heading in `docs/analyzers/fsharp.md`. |

## (b) The defect

**The analyzer was right and the store could not reach it.** For all 280 bindable rows the
analyzer had already emitted the exact published spelling — 224/224 name a
`brain_symbol` whose `name` IS its own file's `relative_path`, and 56/56 name exactly one
`type` heading in the edge's own file. No analyzer change is required or made.

The store has **two** independent blockers:

1. **Every resolution arm is a NAME lookup** (`target_external = <symbol name>`). The
   document symbol is named by a PATH, which no other lane declares, so it sits in the table
   unreachable by every arm. A file-level edge that never had a chance.
2. **The P0-2 gate withdraws it anyway.** All 224 file-identity rows carry
   `bindingPolicy: refused-non-code-target-language` — a gate whose premise ("a name in a
   non-code language is never a call/use/import target") is right for a YAML key or a JSON
   property and wrong for a document symbol, which carries its file's identity and nothing
   else.

Result: **461 referential edges, 0 bound, 0 declared external — 100% unresolved**, which is
a structural defect rather than a name-resolution shortfall.

## (c) What changed

New files only; no analyzer, no `parallel-indexer.ts`, no `member-owner-resolution.ts`:

- `src/ast/markdown-structural-referent.ts` — `resolveMarkdownStructuralReferents(db, projectId)`.
  Two arms (file identity, same-document heading), each a closed predicate over published
  symbols; **five** named refusal classes so every unbound row states why. Idempotent.
- `src/ast/markdown-terminal-referent-probe.ts` — the independent read-only instrument.
  Reports what CAN bind (arms) and what the store HOLDS (bound), separately, so the gap
  cannot be confused with either.
- `src/ast/markdown-structural-referent-gate.ts` — the gate (5 assertions) and its own
  falsifier (`--falsify`, 3 mutants).

## (d) Before / after

| | before | after |
|---|---:|---:|
| referential rows | 461 | 461 |
| **bound** | **0** | **277** |
| arm P (file identity) | 0 | 221 |
| arm H (same-document heading) | 0 | 56 |
| unbound with **no reason** | 403 | **0** |
| declared external (central fix) | 55 | 55 |

Residual 184, every one correctly unresolved: 117 broken link, 55 external,
6 bridge/cross-language, 3 file-target-language publishes no identity (`src/ast/engine.ts`
— a real **cross-lane** gap, tagged not guessed), 3 self-link, 2 coincidence, 1 bare token.
Cross-check: **0** residual rows have a terminal referent the arm missed.

Arm P binds 221 of 224 because 3 are self-links (`docs/analyzers/html.md` →
`docs/analyzers/html.md`).

## (e) Falsification

`npx tsx src/ast/markdown-structural-referent-gate.ts` against the live store is **RED**
(3 assertions) *before* the fix — the check can see the defect.

`--falsify` applies the resolver to a scratch copy, asserts GREEN, then reverts one half at
a time. Each mutant must be caught by the assertion that names its defect:

| mutant | caught by |
|---|---|
| A — every arm-P binding withdrawn | `5-arm-P-proportional`, `4-every-unbound-row-explains-itself` |
| B — arm-P re-pointed at a **different** document symbol | `1-file-identity` |
| C — arm-H re-pointed at a same-named heading **in another file** | `2-same-document-heading` |

All three CAUGHT, each by its own assertion. Idempotence: a second run binds 0 and writes 0
refusals (`alreadyBound: 277`).

## (f) Refused, and why

- **`src/ast/engine.ts`, `src/project/schema.ts`, `script/m14/incoming-gate.ts`,
  `validation/cross-language/queries.sql`** — 4 links naming real project files whose
  language publishes no file-identity symbol. Binding them needs a name guess. Tagged as a
  cross-lane gap instead.
- **3 self-links** — no cycle written.
- **`fsharp.md`, `yaml.md`** — a same-named heading elsewhere is a coincidence, not a target.
- **117 broken links and 2 directories** — reported, never bound to something arbitrary.
- **Directory-case gate exemption** — the P0-2 gate lives in `parallel-indexer.ts`, which is
  lead-only. This resolver runs AFTER the gates and writes the gate's refusal half for every
  row it does not bind, so the gate's policy is not bypassed; its *premise* is scoped to the
  file model by this arm's own exact predicate.

## Reproduce

```
npx tsx src/ast/markdown-terminal-referent-probe.ts                    # before: 0 / 461
npx tsx src/ast/markdown-structural-referent-gate.ts                   # RED on the live store
npx tsx src/ast/markdown-structural-referent-gate.ts --falsify         # GREEN, 3/3 caught
```
