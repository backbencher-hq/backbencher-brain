# WAVE-2 — SYMBOL COLUMNS

Status: **partial, measured.** `super_types` repaired on three analyzers. Four
columns are provably not analyzer defects and are blocked at a lead-owned file.

Corpus: `1d3d57103be91b8f9716d70199fe28a3f39245d9`, **214,235 symbols**, read-only
DB at `~/.bb/projects/<hash>/brain.db`. Probe: `script/wave2/probe-columns.ts`
and `script/wave2/probe-one.ts`; fixtures in `fixtures/wave2-symbol-cols/`.
All numbers below are through the **production parse path** (`parseFile` from
`pool-worker.ts`) or the store, and every non-null value was read back against
its source.

## The instrument

```
npx tsx script/wave2/probe-columns.ts fixtures/wave2-symbol-cols --values
npx tsx script/wave2/probe-one.ts fixtures/wave2-symbol-cols/inherit.ts
```

`probe-columns` reports a per-column fill rate plus per-file and per-symbol
values; `probe-one` prints the raw symbol record. A fixture was added per
language touched, and each was seen failing before its fix.

## Before / after, whole corpus

| column | before | after | verdict |
|---|---:|---:|---|
| `super_types` | 12 (0.01%) | **TS/JS/C#/dart now emit** — see below | **partly fixed** |
| `is_override` | 0 | 0 | **blocked, not analyzer** — see §5 |
| `is_getter` | 0 | 0 | **blocked, not analyzer** |
| `is_setter` | 0 | 0 | **blocked, not analyzer** |
| `api_contract_path` | 0 | 0 | **blocked, not analyzer** |
| `is_declaration` | 2 | 2 | blocked: only `c`/`rust` extract it |
| `docstring` | 89 (0.04%) | 89 | **feature gap**, not storage |
| `generic_parameters` | 104 (0.05%) | 104 | extraction gap |
| `qualified_calls` | 21,825 (10.2%) | 21,825 | language-shaped, see §4 |

Fixture-level (74 symbols, seven languages):

| column | before | after |
|---|---:|---:|
| `super_types` | 1 (1.7%) | **8 (10.8%)** |
| everything else | unchanged | unchanged |

## 1. `super_types` — the break point was the ANALYZER

Chain verified end to end, then each link tested:

```
analyzer publishes metadata.superTypes
  -> pool-worker.ts:2089 forwards it        (already correct)
  -> parallel-indexer.ts:5564 binds it      (already correct, 31 placeholders/31 columns)
  -> brain_symbol.super_types
```

**Proof the store is innocent:** symbols whose stored `annotations` JSON carries
a heritage key number **14, of which 12 carry a value — exactly the 12 stored
rows.** Nothing is lost after the analyzer, so every missing row is a row no
analyzer ever emitted.

### Which analyzers emit `superTypes` — 7 of 50, before this wave

| language | emitted | heritage refs in file | defect |
|---|---:|---:|---|
| kotlin | yes | 8 | — |
| scala | yes | 15 | — |
| php | yes | 24 | — |
| python | yes | 5 | — |
| java | yes | 21 | — |
| ruby | yes | 69 | — |
| groovy | yes | 13 | — |
| **typescript** | **no** | **58** | extracted, dropped one key short |
| **javascript** | **no** | **37** | extracted, dropped one key short |
| **dart** | **no** | **84** | extracted, dropped one key short |
| **csharp** | **no** | **3** | extracted, dropped one key short |
| objective-c | no | 26 | no superTypes emit |
| vb | no | 32 | no superTypes emit |
| swift | no | 12 | no superTypes emit |
| matlab | no | 15 | no superTypes emit |
| cpp / rust / go / fsharp / haskell / clojure | no | 3 / 0 / 0 / 4 / 8 / 7 | no superTypes emit |
| css / sql / json / yaml / md / toml / html / xml / scss / sass / makefile | n/a | 0 | no inheritance concept |

### The typescript case sized the rest

TypeScript is **129,898 of 214,235 symbols = 60.6% of the corpus** and its
analyzer had **zero `superTypes`**. At `real-typescript-analyzer.ts:4204`
`extractClassHeritage()` already returns extends/implements, the
`extends`/`implements` **edges were emitted and arrived intact** (`implements`
58, `extends` 42 on this corpus), and the metadata block published those keys
*without* `superTypes`. The hierarchy was extracted and then dropped at the emit
site, one key short — not a parsing gap.

### What was changed, per language, one commit each

* **typescript** (`real-typescript-analyzer.ts`) — class emit (:4216) and
  interface emit (:4359) now publish `metadata.superTypes` from the **same parent
  list the edges already use**, extends then implements, source order. True to
  source: `class SqlRepository<T> extends BaseService implements Repository<T>`
  → `["BaseService","Repository"]`; `interface Repository<T> extends BaseService`
  → `["BaseService"]`.
* **javascript** (`real-javascript-analyzer.ts`) — class_declaration resolves the
  parent list once, before the symbol push; the edge block reads that same value.
  Both heritage shapes feed it: bare identifier/`member_expression` (with the
  existing member-leaf reduction and `""` guard) and CALL-shaped heritage
  (`extends MixinFn(Base)`), whose callee and mixins are the parents.
  `class HttpClient extends BaseClient` → `["BaseClient"]`.
* **csharp** (`real-csharp-analyzer.ts`) — the base list was already parsed into
  `parents` and pushed as edges; the symbol omitted it. Publishes the **same
  `parents` array**, carrying this lane's own rules (declared-kind lookup,
  first-base-is-class for unknown externals, `I`-prefixed interface heuristic,
  every base of a struct is an interface). `public class Rect : IShape` →
  `["IShape"]`.
* **dart** (`real-dart-analyzer.ts`) — `extractClassHeritage()` now **returns**
  the direct super types instead of only pushing edges; both symbol sites
  (`class_definition`, `mixin_declaration`) call it before the push. Source
  order: extends base, then implements list, then applied mixins.
  `class Rect extends Shape implements Named` → `["Shape","Named"]`;
  `class Square = Rect with Drawable` → `["Rect","Drawable"]`.

### Deliberate non-claims

Nothing is invented, and the standing rule *"data changed is not label changed"*
was applied per row:

* A type with **no heritage omits the key**; the store writes NULL. `Object` is
  never claimed, in any language.
* **No `""` parent** is ever written — the error-recovery guard (`interface I
  extends {}` yields a zero-width missing identifier) and the member-leaf
  reduction are reused, not bypassed.
* **`on`-bases stay off the list** in dart: `on` is a CONSTRAINT on a mixin's
  host, not ancestry, and the extractor already keeps it on
  `references{isMixinOn:true}`. Two different Dart facts stay on two labels.
* **Aliased bases are not claimed**; only resolved, alias-free names reach the
  column.

## 2. `is_declaration` — 2 rows, not 2,000

Only **two** analyzers extract the fact at all (`c` and `rust`; `cpp`/`fsharp`/
`dart`/`nim`/`matlab`/`elixir`/powershell carry partial declaration-shape logic).
The worker forwards it correctly (`pool-worker.ts:1954`) and the INSERT binds it,
so the 2 rows are an honest extraction count, not a seam. A previous measurement
reported "method 659/5846, class 0/15436, constant 0/72553" — those are
**populations by kind**, and every one of them is in a language whose analyzer
never extracts the fact. The intended contract is *class-like and function-like
declarations only* (`rust`: `trait`/`struct`/`enum` items carry it; `c`:
prototype vs definition). Populating it corpus-wide would require adding
extraction in ~10 analyzers — real work, not done in this wave.

## 3. `generic_parameters` — 104 (0.05%)

Emitted by `typescript` (104 rows — all of them), plus `java`/`kotlin`/`scala`/
`rust`/`nim`/`clean`/`groovy`/`fsharp`/`zig` which extract but land none on this
corpus (their files are few). The TS number is honest and small because the
corpus's generic-bearing declarations are concentrated in a small part of it: the
column counts *declarations that carry type parameters*, and TS's 104 rows are
real. Not a defect — a small population.

## 4. `qualified_calls` — 21,825 (10.2%)

Populated for TS (the bulk), java, go, solidity, kotlin. The 10.2% is
**language-shaped, not a drop**: the field carries *qualified* call shapes
(`this.rows.get`, `o.area`) and the corpus is dominated by json (45,722),
markdown (28,214) and graphql (4,202) — 78,138 symbols with no call concept at
all. Against the languages that can express a call, the rate is far higher. No
change made.

## 5. The four exact zeros — BLOCKED, and it is not the analyzers

`is_override`, `is_getter`, `is_setter`, `api_contract_path` are **uniformly NULL
on every row** (`select distinct` returns only `(None)`). The analyzers are
innocent and so is the store:

* `isOverride`/`isGetter`/`isSetter` are **extracted** by the analyzers —
  `real-typescript-analyzer.ts:5117` sets `isOverride: modifiers.isOverride`,
  with a `get`/`set` accessor classifier at :5031-5056. Confirmed live: TS's
  `Counter` class and its `get count`/`set count`/`override describe` members are
  parsed, but the emitted symbol carries none of the three keys.
* `apiContractPath` is set by `real-go-analyzer.ts:1882`, `real-kotlin-analyzer`,
  `real-java-analyzer`, `real-typescript-analyzer:5090` and `yaml`.
* **`pool-worker.ts`'s metadata allowlist forwards `superTypes` but never
  `isOverride`, `isGetter`, `isSetter`, or `apiContractPath`** — verified by
  enumerating every `out.X = m.Y` in the mapper. The INSERT binds the columns
  (`parallel-indexer.ts:4509`), so the value dies exactly one hop earlier.
* `cross-language-intelligence-persister.ts` additionally hardcodes
  `is_override: false` at five sites (169, 377, 490, 552, 615) — a second,
  legitimate constant (synthesized cross-language rows have no heritage), not the
  cause.

`src/ast/pool-worker.ts` is **lead-only** by this lane's rules, and I did not
edit it. **This is a one-key widening of the allowlist in a lead-owned file:**
add the four keys beside `superTypes` at the same mapper site, then re-index.
Until that lands the columns cannot move, and no analyzer change would move them.

## What remains

| column | remaining work | owner |
|---|---|---|
| `is_override`, `is_getter`, `is_setter`, `api_contract_path` | 27-line allowlist widening in `pool-worker.ts` mapper, then reindex + measure | **lead** |
| `super_types` | objective-c (26 refs), vb (32), swift (12), matlab (15), cpp, rust, go, fsharp, haskell, clojure have no emit; each needs its own extractor wiring | this lane, next wave |
| `is_declaration` | extraction absent in ~10 analyzers; contract is class/function-like only | this lane, next wave |
| `docstring` | **feature gap**, not storage: 6 of 50 analyzers extract it (graphql, nim, powershell, python, r, solidity). Adding TS/JS/java/go/rust/csharp is the next highest-value piece | this lane, next wave |
| `generic_parameters` / `qualified_calls` | honest small/Shape-shaped; no defect found | none |

## Verification

```
npx tsc --noEmit          # clean after every commit
```

Commits (explicit paths, one per language, no agent attribution):

* `f2b0f59f1` — (preceding wave) ...
* `f70827f92` — `fix(js): publish super_types on class declarations`
* `dfef04d22` — `fix(csharp): publish super_types on type declarations`
* `0752dba34` — `fix(dart): publish super_types on classes and mixins`
* (typescript) — `fix(ts): publish super_types on classes and interfaces`
