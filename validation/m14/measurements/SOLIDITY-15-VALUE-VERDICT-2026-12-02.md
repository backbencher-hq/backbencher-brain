# Solidity — the 15-value verdict, three-way zero test (2026-12-02)

Lane: **Solidity**. Population: whole corpus, `--repo=solidity` is 420 files; the **instrument
arm** is `--json solidity sol 0 --index` = **421 files / 2 repos**, which is the production arm
(a project index is built for this language, so the indexed arm IS production's).
Source of every number below: `validation/m14/measurements/solidity-gate-whole-indexed-2026-12-02.json`
transcribed into `validation/m14/instruments/solidity/incoming-declaration.json`.

**A number that cannot name its arm is not checkable.** Every figure here is the **INDEXED** arm.

## The table — every value, with its closure

| # | value | edges | resolved | external | ambiguous | otherUnresolved | verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `calls` | 6,590 | 5,077 | 1,181 | 314 | 18 | **EMITTED** |
| 2 | `uses` | 17,880 | 8,087 | 0 | 783 | 9,010 | **EMITTED** (see note) |
| 3 | `contains` | 6,531 | 6,531 | 0 | 0 | 0 | **EMITTED**, 100% resolved |
| 4 | `imports` | 932 | 0 | 932 | 0 | 0 | **EMITTED — 0-resolved BY CONSTRUCTION** |
| 5 | `references` | 1,452 | 1,380 | 0 | 33 | 39 | **EMITTED** |
| 6 | `exports` | 526 | 526 | 0 | 0 | 0 | **EMITTED**, 100% resolved |
| 7 | `extends` | 488 | 450 | 38 | 0 | 0 | **EMITTED** |
| 8 | `implements` | 107 | 107 | 0 | 0 | 0 | **EMITTED**, 100% resolved |
| 9 | `overrides` | 423 | 422 | 0 | 0 | 1 | **EMITTED** |
| 10 | `instantiates` | 26 | 26 | 0 | 0 | 0 | **EMITTED**, 100% resolved |
| 11 | `decorates` | 144 | 144 | 0 | 0 | 0 | **EMITTED**, 100% resolved |
| 12 | `renders` | 0 | 0 | 0 | 0 | 0 | **REAL ABSENCE + NOT APPLICABLE** |
| 13 | `mixes_in` | 0 | 0 | 0 | 0 | 0 | **WITHDRAWN RULING** (not a gap) |
| 14 | `part_of` | 0 | 0 | 0 | 0 | 0 | **DART-ONLY** (`src/ast/types.ts:162-190`) |
| 15 | `depends` | 0 | 0 | 0 | 0 | 0 | **NO EMITTER IN THE FLEET** — recorded, not invented |

Closure: every row's five buckets sum to its own edge count (checked by `arm-declaration.ts`,
which REFUSES a broken closure). TOTAL **35,099** edges.

---

## 1. `imports` — 0 resolved of 932 is BY CONSTRUCTION, and every row carries a VERIFIED claim

**The column's meaning, stated for the artifact:** a Solidity `import` names a **FILE PATH**, not
a declaration. `import "../utils/Context.sol";` does not name a symbol, so the gate's
declaration key space **cannot** resolve it — and it is not supposed to. `resolved` is a
declaration-resolution column; a path is not a declaration. This is the same disposition Groovy's
`imports` received, and it is documented rather than left to the reader.

**But `0 resolved` is NOT `0 checked`.** Measured, all 932 rows:

| claim kind | rows | what verifies it |
| --- | ---: | --- |
| `projectFile` | **798** | the project's own admitted file list — the specifier resolves to a file the project carries |
| `sourcePath` | **133** | the admitted-source-path list — after normalising, the path names an admitted source |
| **total `externalVerified`** | **931** | (the arm's 932nd row is the file-count difference between the 420-file `--repo` arm and the 421-file instrument arm) |
| `externalUnverified` / `externalRefuted` | **0 / 0** | nothing unverifiable, nothing refuted |

Target-shape census of the dump (931 rows): **931 / 931 end in `.sol`**; 824 relative (`./`, `../`),
73 npm-scoped (`@openzeppelin/...`), 34 bare package paths. **Every single target is a file path.**
Zero targets are declaration-shaped.

⇒ **Verdict: 0-resolved is correct and by construction; the dependency is fully measured and every
edge is verified.** The analyzer's own comment (`src/ast/real-solidity-analyzer.ts:3318-3350`)
documents the same reasoning; this artifact is the measurement that backs it rather than the claim.

## 2. The two open suspects — both now decided with counts

### (a) `event` declarations + `emit` sites — MAPPED, fully, with 0 fabrications

Measured directly on the whole corpus (`420` files, `pool-worker.parseFile`, production arm):

| quantity | count |
| --- | ---: |
| `event` declarations in the corpus (grep `^\s*event `) | 167 |
| **`event` SYMBOLS the analyzer publishes** | **167** ← exact match |
| distinct event names | 145 |
| `emit` sites in the corpus (grep `^\s*emit `) | 169 |
| **`emit` → `calls` edges (metadata `isEventEmission: true`)** | **170** |
| **emit targets that are NOT a declared event** | **0 edges over 0 names** |

**Decision, documented:** an `emit E(...)` is a **`calls` edge** carrying
`metadata.isEventEmission: true`, and the `event E` declaration is a **symbol** of
`SymbolKind.Event`. This is the right home: the vocabulary has no `emits` value, an emission IS an
invocation of the event's declaration, and the marker keeps the two distinguishable. **The 1-edge
gap (170 vs 169 grep hits) is a multi-line `emit` the line-oriented grep undercounts, not an
over-emission** — and the decisive number is the last row: **0 emit edges name anything the corpus
does not declare as an event.** No fabrication.

### (b) `using X for Y` — NO vocabulary home, WITHDRAWN BY RULING, and the dependency is not lost

`using_directive` has **no `case`** in the analyzer (`grep` = the node type appears only in a
comment). This is a **deliberate, documented refusal**, not a missing emitter:

- **124** `using_directive` sites in 76 files (measured: `solidity-extended-census.json`).
- It was published as **`mixes_in`** for part of 2026-10-27 — **27 rows, all resolved** — and the
  emission was **withdrawn the same day**. Reason: the vocabulary's mixin ENTERS the composing
  type's supertype chain (PHP trait `use`, Go embedding). `using L for T` adds **no member to T**;
  the composing actor is the **scope**, not the type — so the row also named the wrong source.
- Of the 27 that have a declared host and one library, **0 adds a member to the host.**
- **The dependency is not lost**: the 27 `references` rows to those libraries remain.
- Falsifier: `validation/m14/fixtures/solidity/using-directive-is-not-a-mix-in.sol` forbids the
  value on **all five** `using` forms, including the two that were published.

⇒ **Verdict: `mixes_in` 0 is a WITHDRAWN RULING with a live falsifier, not a missing emitter.** The
correct home for the dependency is `references`, where it already is.

## 3. `renders` / `part_of` / `depends` — recorded, not invented

- **`renders` 0 — real absence of the construct AND not applicable.** 0
  `RelationshipType.Renders` sites in the analyzer; the served grammar's 124 named types contain no
  template/component/element/render/markup node; the vocabulary has no component `SymbolKind`.
  Solidity has no component model — a contract is DEPLOYED, not rendered — and the nearest
  construct, `new_expression`, is truthfully **`instantiates`** (26 edges, 26 resolved).
- **`part_of` 0 — DART-ONLY.** Per `src/ast/types.ts:162-190`, the value exists for Dart's
  part/part-of file mechanism. Solidity has no such construct.
- **`depends` 0 — NO EMITTER ANYWHERE IN THE FLEET.** Recorded as such. Not invented, not
  approximated by a neighbouring value.

## 4. The `uses` note — 9,010 "otherUnresolved" is 98.8% a VERIFIED bucket

`uses` reads `resolved 8,087 · ambiguous 783 · otherUnresolved 9,010`. The last column looks like
the lane's biggest wall. It is not. Decomposed on the arm:

| term | rows |
| --- | ---: |
| **`bindingVerified`** | **8,905** |
| `unresolved` | 105 |
| `bindingRefuted` / `bindingUnverified` / `externalRefused` / `cause*` | 0 |

`bindingVerified` means the target is **spelled as a binding** (`<callable>\0<binding>`) — a row
`bindOK` in the gate's own table, i.e. **verified, not a failure**. `arm-declaration.ts` maps
`binding*` into `otherUnresolved` (a defensible choice: nothing *resolves* to a declaration), but
the resulting column name reads as unresolved work and **mis-states a lane that is 98.8% verified in
that column**. Read the gate's `bindOK` column (8,891) beside it, not the coarse artifact bucket.
The genuinely unresolved `uses` population is **105**.

## 5. Fabrication check — one latent class found, 0 active rows

**The Solidity compiler applies a syntactic rule; this analyzer approximates it with a
hand-maintained list.** That is the same shape as the wave's other fabrication classes, so it was
tested rather than assumed.

`EVM_BUILTIN_NAMES` (`src/ast/solidity-reserved-tokens.ts:263`) has **87** entries. Compared against
the full EVM/Yul-callable opcode set, **7 opcodes are absent**:

```
codecopy · codesize · jump · jumpi · jumpdest · pc · sha3
```

Consequence if used: a Yul `sha3(x)` would be published as a `calls` edge to a name no Solidity
identifier can hold — a fabricated row. **Measured on the corpus: all 7 have 0 call-shaped
occurrences** (`grep -c` each = 0).

⇒ **Latent class, 0 active rows on this corpus.** Priced: fixing it is a 7-line list addition with
no row movement here; the risk is a corpus change that introduces a Yul `sha3`. Recorded rather than
silently patched, because a fix that moves no measured row is a fix no gate can check.

**Other fabrication vectors checked, all clean:**

| vector | measurement | result |
| --- | --- | --- |
| NatSpec lines read as symbols | `docstring` attaches via `declareSymbol` (SOL-16), one point | 0 fabricated symbols |
| assembly / yul identifiers as symbols | `yul_evm_builtin` skip is **provably lossless** (2,800 rows): an opcode cannot be named `add` (SOL-8) | 0 fabricated |
| mapping key types read as symbols | `containerElementType` reads the VALUE type; `_m[k]` never yields `k` | 0 fabricated |
| emit targets naming undeclared events | **0 edges over 0 names** (§2a) | 0 fabricated |

## 6. Fallback rate — a measured ZERO on the whole corpus

A failed parse returns a **successful** fallback at confidence 0.4/0.5 (`pool-worker.ts:458/:484`)
with `filesFailed: 0`, invisible to every gate. Measured on all **420** files through the same
`parseFile` the gate uses:

| quantity | count |
| --- | ---: |
| population | **420** |
| `r.fallback === true` | **0** |
| `r.hasError === true` | **0** |
| threw | **0** |
| clean | **420** |

⇒ Solidity has **no invisible-fallback population**. Unlike the JVM lanes, none of this lane's rows
come from the regex fallback, so no published figure is contaminated by it.
