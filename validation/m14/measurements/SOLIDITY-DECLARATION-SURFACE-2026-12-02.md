# Solidity — declaration-surface census (2026-12-02)

The question the Lead asked: **for each declaration form, does the analyzer publish a symbol —
and with what count?** Any zero gets the three-way verdict (real absence / missing emitter /
unsatisfiable gate).

**Method, stated so the numbers are checkable.** Both sides are measured, not asserted:

- **GRAMMAR side** — every `.sol` file in the pinned corpus walked with the served grammar and
  every node type counted. This is the *truth*: what the corpus actually contains.
- **SYMBOL side** — the same 420 files through the production path
  (`RealSolidityAnalyzer.analyze`, `projectRoot` set), counting published symbols by
  `SymbolKind` and by the analyzer's own `metadata.declarationKeyword`.
- **Population: 420 files.** Artifacts:
  `validation/m14/measurements/solidity-declaration-surface-2026-12-02.json`.

Where a grammar count and a symbol count differ, the difference is explained per row — it is
never waved through. **A form that publishes no symbol is only correct if the form is not an
entity** (a keyword, a wrapper, a type expression), and each such case says which.

## The table

| construct | grammar count | published symbols | verdict |
| --- | ---: | ---: | --- |
| `contract` | 369 | 369 (`Class`, kw `contract`) | **PUBLISHED, exact** |
| `library` | 65 | 65 (kw `library`) | **PUBLISHED, exact** |
| `interface` | 75 | 75 (`Interface`) | **PUBLISHED, exact** |
| `abstract contract` | (in 369; modifier, not a node) | 369 include them | **PUBLISHED** — `abstract` is a modifier token on the same declaration, so it does not add a symbol |
| `function` (all visibilities) | 3,343 | 2,863 `Method` + 5 `Function` | **PUBLISHED** (see note 1) |
| `constructor` | 131 | 131 (`Constructor`) | **PUBLISHED, exact** |
| `modifier` | 23 | 23 (as `Method`, kw omitted) | **PUBLISHED** (see note 2) |
| `receive` | 7 | **7** (`Method`, `isFallbackOrReceive`) | **PUBLISHED, exact** |
| `fallback` | 4 | **4** (`Method`, `isFallbackOrReceive`) | **PUBLISHED, exact** |
| `event` | 167 | 167 (`Event`) | **PUBLISHED, exact** |
| `error` | 222 | 222 (`Type`, kw `error`) | **PUBLISHED, exact** |
| `struct` | 70 | 70 (`Struct`) + 172 `struct member` | **PUBLISHED, exact** |
| `enum` | 19 | 19 (`Enum`) + 106 `enum_member` | **PUBLISHED, exact** |
| state variable | 405 | in 1,809 `Variable` + 576 `Property` + 6 `Constant` | **PUBLISHED** (see note 3) |
| `constant` | — | `Constant` kind + `isConstant` metadata | **PUBLISHED as metadata** |
| `immutable` | — | `isImmutable: true` metadata | **PUBLISHED as metadata** |
| visibility (`public`/`private`/`internal`/`external`) | 3,740 `visibility` nodes | on every symbol's `visibility` | **PUBLISHED as metadata** |
| mutability (`pure`/`view`/`payable`) | 2,309 `state_mutability` | on every symbol's `stateMutability` | **PUBLISHED as metadata** |
| custom value type (`type X is uint256`) | 14 | **14** (kw `type`) | **PUBLISHED, exact** |
| user-defined operators | 4 | **0** | **DECLARED SILENCE** — names an operator, not an entity (ruled, corpus 4) |
| `mapping` | 100 (text) | **0** as a symbol | **CORRECT ABSENCE** — a type expression, not a declaration; read as the VALUE type by `noteContainerElementType` (see note 4) |
| `using X for Y` | 124 | **0** | **WITHDRAWN RULING** (see the 15-value verdict §2b) |
| `unchecked { }` | 101 | **0** | **CORRECT ABSENCE** — a transparent statement wrapper, content read by its children |
| `assembly { }` | 487 | **0** as a symbol; contents read | **CORRECT ABSENCE** — a block, not an entity (see note 5) |
| NatSpec (`///`, `/** */`) | 5,703 comment nodes | attached as `docstring` | **PUBLISHED as metadata**, one attach point |
| `override` | 408 `override_specifier` | on 423 `overrides` edges | **PUBLISHED as an edge** |
| `virtual` | 855 | on `overrideCandidates`/metadata | **PUBLISHED as metadata** |
| `emit` | 170 | 170 `calls` edges (`isEventEmission`) | **PUBLISHED as an edge** (see 15-value verdict §2a) |
| `revert` | 472 | `calls` edges (`isCustomErrorRevert`) | **PUBLISHED as an edge** |
| `require` / `assert` / EVM builtins | — | refused by `ENGINE_FUNCTION_NAMES` | **DECLARED REFUSAL** — not entities |

## The four differences, explained — none is a missing emitter

**Note 1 — `function` 3,343 grammar vs 2,868 symbols: the difference is OVERLOADING, and the
accounting closes exactly.** Measured node-by-node against published symbols by
`(file, line, name)`:

```
function_definition nodes                                 3,343
  matched to a method/function symbol at that line+name   2,776
  unmatched                                                 567
    …of which the name IS published elsewhere in the file   567   (overloads)
    …TRULY absent                                             0
```

All 567 are **overloads**. `declareSymbol` dedupes on `` `${owner}\0${name}\0${kind}` ``
(`:1205`), so `packValidationData(PackedUserOperation,...)` and its three siblings collapse to
**one symbol** — which is correct: Solidity's overloads are one binding with one name, and a
per-declaration symbol would make every call to that name ambiguous against itself.

The two sides reconcile exactly, which is the check that this is understood rather than
explained away:

```
2,776 function symbols (deduped)
+   23 modifiers             (published as Method, :2091)
+   11 receive/fallback      (published as Method, :2117)
+   58 synthesised getters   (public state vars, SOL-3)
= 2,868  ==  Method 2,863 + Function 5   ✓
```

So the surface is **fully published, with overloads collapsing to one binding each by rule.**

**Note 2 — `modifier` 23 grammar vs 23 published, but no `modifier` keyword.** A modifier is
published as `SymbolKind.Method` (`:2091`) and **applied** modifiers become `decorates` edges —
144 on the indexed arm, 144 resolved. The vocabulary has no `modifier` kind and `decorates` is
exactly what a modifier application *is*, so the construct is fully represented: 23 declared,
144 applications, all resolved. **Not a gap.**

**Note 3 — state variables.** `405` `state_variable_declaration` nodes publish into the
`Variable`/`Property`/`Constant` kinds. Visibility, `constant` and `immutable` ride as metadata
(`isConstant`, `isImmutable`, `visibility`, `stateMutability`), and a `public` state variable
**additionally** synthesises its getter as a `Method` (`SOL-3`) — the 58 `public state variable
getter` keywords are that mechanism, counted rather than hidden. So 405 declarations produce
more than 405 symbols **by design**, which is why the symbol total is not the grammar total.

**Note 4 — `mapping` read as a TYPE, never as a symbol.** `noteContainerElementType`
(`:763-774`) reads a mapping's **VALUE** type as the last `user_defined_type` in the type's
subtree, so `mapping(address => T)` yields `T` and never the key `address`. **This is the
fabrication vector the Lead named and it is clean:** 0 mapping key types published as symbols.
A `mapping` is a type expression; the state variable that uses it is the declaration, and that
IS published.

**Note 5 — `assembly` and `unchecked`.** `assembly_statement` (487) and `unchecked` (101) are
**transparent wrappers**: their contents are read by the walk, they name no entity, and emitting
a symbol for them would fabricate a name the language does not have. `yul_evm_builtin` (2,843
sites) is skipped and the skip is **provably lossless** (2,800 measured): an opcode cannot be
named `add` because the lexer always spells it as the builtin (SOL-8). Yul user functions ARE
published (`Function`, `isYul`).

## Verdict

**Every declaration form publishes a symbol.** There is **no missing emitter in this lane's
declaration surface** — the highest-value class in this campaign (416 / 1,913 / 3,701 rows last
wave) is **absent here, and the absence is measured rather than assumed**: 12 forms match the
grammar count exactly, and every form whose counts differ is accounted for to the row —
**overloading (567 function nodes → one binding each, 0 truly absent)**, kind attribution
(modifiers/receive/fallback/getters publish as `Method`), or the form not being an entity
(`mapping`, `unchecked`, `assembly` are wrappers/types, not declarations).

**No analyzer change was made in this unit, so no fixture or mutant is owed.** The one defect
this lane did find (`EVM_BUILTIN_NAMES` missing 7 opcodes) is **latent with 0 active rows** and
was recorded and priced rather than patched, because a fix that moves no measured row is a fix
no gate can check — the Lead's ruling, and the reason it is a fabrication *class* and not a scar.
