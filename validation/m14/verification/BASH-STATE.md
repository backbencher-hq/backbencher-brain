# BASH lane — state

**As of:** 2026-11-29 (final round)
**Analyzer:** `src/ast/real-bash-analyzer.ts`
**Spec:** `script/m14/spec/bash-completeness.json`
**Lane doc:** `docs/analyzers/bash.md`
**Rulings:** `design_decision.decisions` in the spec (BD1–BD19)
**Worklist / gate log:** `validation/m14/verification/BASH-FINAL-ROUND.md`

This page exists because the analyzer's own header cited it at two sites and §SECTION B cited it at a
third, while the file had never been written — so three citations in this lane were unfalsifiable from
a fresh checkout. It is a **state record**: every number below is read from an artifact named beside
it, and none is restated from prose.

---

## 1. Relationship vocabulary — 7 emitted, 7 ruled

Whole **DECLARED ARM population at HEAD**: **3,367 admitted `.sh`/`.bash`/`.zsh` files across 118
repositories, 0 parse failures, 0 degraded, 151,033 edges.**
(150,981 before BD20 restored 52 shadowed call edges.)
Source: `npx tsx script/m14/incoming-gate.ts bash sh,bash,zsh 0`
(log: `validation/m14/measurements/bash-final-gate-table-2026-11-29.log`).

| type | edges | resolved | ambiguous | unresolved | extOK | ext? | closes? |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `calls` | 46,576 | 14,965 | 3,369 | 28,152 | 0 | 90 | ✓ |
| `uses` | 68,771 | 55,844 | 4,992 | 6,878 | 1,057 | 0 | ✓ |
| `contains` | 32,879 | 32,879 | 0 | 0 | 0 | 0 | ✓ |
| `references` | 570 | 20 | 30 | 520 | 0 | 0 | ✓ |
| `exports` | 1,661 | 1,617 | 44 | 0 | 0 | 0 | ✓ |
| `overrides` | 85 | 83 | 2 | 0 | 0 | 0 | ✓ |
| `part_of` | 491 | 295 | 111 | 85 | 0 | 0 | ✓ |
| **TOTAL** | **151,033** | **105,703** | **8,548** | **35,635** | **1,057** | **90** | ✓ |

`imports` is **0 rows by rule** (BD16): a same-scope `source`/`.` is TEXTUAL INCLUSION and is published
as `part_of`, not `imports`; the `ImportInfo` payload channel still carries the site.

`extends`, `implements`, `instantiates`, `decorates`, `renders`, `mixes_in` are **never emitted**, each
ruled inapplicable on a grammar measurement (0 candidate productions among the 280 served node types)
and pinned by a forbid-row fixture.

**Every row closes arithmetically**: `edges = resolved + ambiguous + unresolved + extOK + ext?`, checked
per type. The residual is `ambiguous + unresolved = 44,183` of 151,033 (**clause 1 FAIL**, declared).

## 2. `instantiates` — the section-B instrument artifact

A `completeness-inventory` section-B reading of "bash EMITS `instantiates`" is an **instrument
artifact, not a bash fact**. Its `emittedKinds()` parses every non-JSON file in the fixture directory —
including the 65 `.ts`/`.mts` helper modules this lane's instruments are written in — and attributes the
TypeScript analyzer's `new X()` rows to this lane. **43 rows measured; every one detected as
`typescript`.** The lane's own emission census reads `instantiates = 0`, and `fixtures/bash/no-instantiation`
pins the absence with forbid rows over array literals, `declare -A`, a command literally named `new`, a
factory function and command substitution.

## 3. Gates and evidence (all at HEAD)

| check | command | state |
| --- | --- | --- |
| Fixtures | `npx tsx script/m14/run-fixtures.ts --lang bash` | **37 pass / 0 fail** |
| Mutants | `BB_MUTANT_ONLY="bash/" npx tsx script/m14/mutate-analyzer.ts` | **23 CAUGHT / 0 SURVIVED** |
| Typecheck | `npx tsc --noEmit` | clean |
| Completeness | `npx tsx script/m14/completeness-inventory.ts --lang bash` | 61 types classified, lane-pass **8/8 (A–H)** |
| Differential | `npx tsx script/m14/differential.ts --lang bash` | MISSING **0** / unexplained **0**, hash `93dbe4539798b0ca` |
| Analyzer docs | `npx tsx script/m14/verify-analyzer-docs.ts --lang bash` | 8/8 sections, **0 unexplained ontology cells** |

## 4. The two populations, never interchangeable

- **ARM (the declaration's)**: 3,367 admitted `.sh`/`.bash`/`.zsh` under the 1 MiB cap, 118 repos,
  151,033 edges. Gate numbers in §1 are the ARM numbers.
- **CENSUS**: 2,962 git-tracked `.sh`/`.bash` under 400 KB. Construct counts (calls 43,060 · uses
  62,834 · exports 1,609 · contains 28,068 · references 518 · overrides 19 · part_of 470) are CENSUS
  counts and are never quoted as ARM counts.

The declaration was generated 2026-10-31 on **3,479** files / 154,351 edges and has since moved; the
spec's `_population_now` records the move once and every historical figure keeps its own label.

## 5. Where the residual goes — every class named and priced

`ambiguous + unresolved = 44,183`. Partitioned by `validation/m14/fixtures/bash/probe-bash-residue-classes.mts`
into 23 named classes that are asserted to sum exactly.

| class | population | disposition |
| --- | ---: | --- |
| `calls` naming a bare identifier the project does not declare | 27,254 | **DECLINED.** No falsifiable claim exists: a false bash external claim reads `ambDeclOnly`, never `externalRefuted` (`probe-bash-claim-refutability.mts`). The shell's own `type -t` resolves 17,668 of 30,826 of them to a PATH program and leaves 13,158 unresolvable. Ruling: `validation/m14/measurements/bash-class1-external-ruling-2026-11-29.md` |
| `uses` naming a bare identifier the project does not declare | 7,935 | same wall as above; no claim made |
| function-name collisions (BD15 territory) | 2,290 | named, ruled under BD15 (same-file-multi / cross-file-only), not the basename defect closed by BD18 |
| `references` to a path outside the admitted set | 520 | a mention row whose target is a filesystem path, not a symbol; legitimate and unresolvable by construction |
| `calls` to a name no file declares but the shell builtin set does not cover | remainder | in the 23-class table with its own count |

**`unset` (BA-G1, the lane's only declared gap)**: 594 operands across 161 files, measured by
`probe-bash-unset-shapes.mts`. **DECLINED** — no ontology type expresses unbinding; `uses` would assert
a read that does not happen. Priced, with a run falsifier, in
`validation/m14/measurements/bash-unset-ba-g1-ruling-2026-11-29.md`.

## 6. Known shared-machinery dependencies (not this lane's to fix)

- `keepSymbol` in `src/ast/pool-worker.ts` deleted a legal bash variable named `this`. Reported with a
  measurement and **fixed by the lead on main** (`b90a307ec`); 1 file / 1 declaration on the ARM
  population. Report: `validation/m14/verification/BASH-THIS-DENYLIST-REPORT.md`.
- The incoming gate treats `:` as a path separator, which affects `kube::`-style names (72 edges). A
  gate-side issue owned by the lead; this lane does not work around it.

## 7. What is NOT claimed

- **Clause 1 (residual) FAILS** at 44,183 of 151,033. That is the honest number, and this lane's
  position is that the majority of it is not closable by any correct claim.
- No external marker is emitted for a bare command name. See §5 for the measurement that decides it.
- The lane does not classify itself; `script/m12/bash-node-types-compare.ts` derives the node-type
  classification and the spec records it.
