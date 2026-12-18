# `audit:grammar` — 2026-12-17 failure: diagnosis and required work

`npm run verify` aborts at step 4 (`audit:grammar`), so the ~380 verifiers after it
never run. This file records what the failure actually is, measured, before any fix
is attempted.

## The gate's verdict

```
dead-literal gate FAILED: 32 unregistered, 4 count regression(s), 0 unrecorded repayment(s)
REGRESSION elixir 0 -> 1, erlang 0 -> 28, fsharp 0 -> 1, typescript 0 -> 1
```

The register at `validation/m14/grammar-audit-baseline.json` records **0** for every
one of these languages, so all 32 literals are new to it.

## Provenance: not a regression from the resolution work

A worktree at the pre-work commit `68787f455` runs this auditor and produces a
**byte-identical set** of `UNREGISTERED` lines and the same `32 unregistered, 4 count
regression(s)` summary. The drift is pre-existing.

## Where the 32 findings come from

Grouping the `UNREGISTERED` lines by their extraction site:

| count | site |
|---|---|
| 28 | `real-erlang-analyzer.ts:const:BUILTIN_TYPES:171` |
| 1 | `real-elixir-analyzer.ts:comparison:2788` |
| 1 | `real-fsharp-analyzer.ts:comparison:3838` |
| 1 | `real-solidity-analyzer.ts:const:ADDRESS_TYPES:358` |
| 1 | `real-typescript-analyzer.ts:comparison:981` |

## The 28: an EXTRACTOR defect, not 28 dead branches

`script/m14/audit-analyzer-grammar.ts` decides a const array holds tree-sitter node
types **by the identifier's name**:

```
if (/^[A-Z_]*(TYPES|KINDS)[A-Z_]*$/.test(id)) { ...collect every string... }
```

`BUILTIN_TYPES` matches that name. It does not hold node types. It is a set of
**Erlang language type names** (`any`, `bitstring`, `pid`, `mfa`, …) and the only
consumer is a membership test on an identifier's text, converted to a *metadata*
claim about externality:

```
const builtinType = BUILTIN_TYPES.has(name) && !ctx.declaredTypes.has(name)
```

`...BUILTIN_TYPES` is also written into `metadata.languageNamespace`, the vocabulary
of ER-D51's strict-absent policy. Neither is a tree-sitter position, so none of these
strings can be a dead grammar branch — a `nodeTypeForId` lookup was never performed
on them.

Corroboration from the grammar itself (enumerated from
`wasm/tree-sitter-erlang.wasm`, 338 node types): the 28 are absent as node types,
while `tuple`, `arity`, `atom`, `binary`, `char`, `float`, `integer`, `list`,
`module`, `string` *are* present. That mixture is what a list of Erlang *language*
types looks like, not a list of node types.

## The remaining 4: each needs its own decision

Grammar enumeration, same method:

| language | literal | in grammar? | what the analyzer is doing |
|---|---|---|---|
| elixir | `defexception` | **no** | `node.type === "defexception"` — a macro call, never a node type. The grammar's own relevant type is `struct`. |
| fsharp | `namespace_defn` | **no** | the grammar declares `namespace`; `namespace_defn` is a spelling this analyzer invented. The sibling `module_defn` DOES exist, which is likely why the wrong name went unnoticed. |
| typescript | `type_only_import` | **no** | compared against `node.type`; the grammar's import vocabulary is `import_statement`, `import_clause`, `import_specifier`, `namespace_import`, … |
| solidity | `address payable` | **no** (as one type) | `ADDRESS_TYPES = new Set(["address","payable","address payable"])`, matched with `.has(only)` where `only` is normalised type text. `address` and `payable` are BOTH real node types; the composite is a *source spelling* that the file's own comment says `typeTextOf` normalises to `payable`. |

The solidity entry is therefore a third kind: not a node type and not a language
type, but a **source-text spelling** — the same shape as the erlang case, one level
down.

## Required work (nothing here is "make the gate pass")

1. **Extractor**: stop inferring node-type-ness from an identifier name. The
   discriminator must be *how the const is consumed* (a `.type ===` comparison, a
   `*ByType` helper argument) or an explicit opt-out declaration. Anything weaker
   re-creates this defect under another variable name.
2. **elixir / fsharp / typescript**: decide per language whether the branch is dead
   (delete it) or misspelled (fix the spelling against the grammar). Each needs a
   measurement, not a registration.
3. **solidity**: the composite spelling must be justified as a source-text literal,
   not registered as a node type.
4. **Register**: only after (1)-(3), regenerate
   `validation/m14/grammar-audit-baseline.json`. A registration written before the
   code is fixed is a suppression, and the gate's own rule forbids recording debt as
   a substitute for repayment.
5. **Then** run the whole chain to the next failing gate; ~380 verifiers have not
   run yet because this step aborts the chain.

## Note on literals that ARE found in the grammar

`ADDRESS_TYPES` is written `["address","payable","address payable"]`; on the
`address payable` search a `"The system cannot find the file specified."` string
appeared in output. That was **build output from `npm run build` running
concurrently in the same terminal**, not a grammar node type and not anything this
auditor reads. It is recorded here only so a future reader who finds the string in a
transcript does not chase it.
