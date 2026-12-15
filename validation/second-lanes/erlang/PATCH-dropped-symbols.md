# ER-D54 · the store drops emitted symbols — two causes, both BELOW the analyzer

**Status: NOT FIXED HERE.** Both causes are in the store path
(`src/ast/parallel-indexer.ts` / `src/ast/analysis-exclusions.ts`), which this lane is forbidden
to edit. The erlang analyzer is CORRECT for both: it emits every symbol, with the right name and
the right line. Nothing in `src/ast/real-erlang-analyzer.ts` or `src/ast/erlang-*.ts` is changed.

Probe: `npx tsx validation/second-lanes/erlang/probe-er-d54-drop.ts`
(corpus `<corpus-root>/bb_tests/repositories/rebar3`, store `.tmp-erlang-first/…/brain.db`).

## The reported case — 21 emitted, 20 stored — REPRODUCED, cause (a) is REFUTED, cause (b) is the cause

`apps/rebar/src/rebar_hex_repos.erl`:

| | count |
|---|---|
| `ASTEngine.parseFile(...).symbols` | **21** |
| `brain_symbol` rows for that `file_id` | **20** |
| missing | **`anon_repo_config` @ line 62** (exactly one; no other name differs) |

Cause **(b)** — "a store-time guard drops the emitted node" — but not a *node-shape* guard: it is
the **name-artifact filter** at `analysis-exclusions.ts:144`:

```ts
if (/^(anonymous|anon|unnamed)[_-]/i.test(name)) return true   // analysis-exclusions.ts:144
```

consumed by `parallel-indexer.ts:7100-7103`, where a rejected name is `continue`d **after** the
analyzer published it and **before** `stmt.insertSymbol.run`:

```ts
const nameIsArtifact = isFallbackResult
  ? isIndexArtifactNameStrict(symbol.name, fileLang)
  : isIndexArtifactName(symbol.name, fileLang)
if (symbolStartLine < 1 || nameIsArtifact) continue
```

Measured: `isIndexArtifactName("anon_repo_config", "erlang") === true`.

Cause **(a)** — insert-id collision / `INSERT OR IGNORE` — is **REFUTED for this symbol**, with
evidence:

* The row is **absent entirely**, not present-with-another-name: `select count(*)` for
  `file_id LIKE '%rebar_hex_repos.erl'` is 20, and no row anywhere in the store carries
  `name = 'anon_repo_config'` or a `qualified_name` like it.
* No other symbol in that file is named `anon_repo_config` at any line, so there is nothing for an
  id or a name to collide with. (`symbolStorageId` is `fileId:name:line`.)
* The store was built at `00:50:18` from commit `5294d994e`, and `rebar_hex_repos.erl` is
  `has_syntax_errors = 0`, `error_report = NULL` — the parser saw a clean file.
* The regex is the *only* predicate between the analyzer and the INSERT that can refuse this name,
  and it matches. The mechanism is overshoot, not a collision.

**Why it is a real defect, not a naming nicety.** `anon` here is the ordinary English word
"anonymous", not an anonymous-function placeholder. The filter was written for generated names
(`anon_fn_12`, `anonymous_0`, `unnamed_3`) and it catches an ordinary identifier that happens to
start with those three letters. The loss is invisible: the `-export` at `:9`, the `contains` at
`:62` and the local call at `:72` all reference a symbol that no row can ever resolve to.

### Falsifier for the fix (goes RED on revert)

Any replacement of `^` with a boundary that still excludes a real identifier fails, and any
weaker rule that stops catching the generated class fails the control:

```
RED  isIndexArtifactName("anon_repo_config", "erlang") === true   // today
GREEN isIndexArtifactName("anon_repo_config", "erlang") === false
GREEN isIndexArtifactName("anon_fn_12", "erlang")       === true  // the class it exists for
GREEN isIndexArtifactName("anonymous_repo", "erlang")   === false  // ordinary word, no counter
```

The shape that satisfies all three is "the noise word followed by a DIGIT or a trailing
`_<digits>`" (e.g. `anon_12`, `anon_fn_12`, `unnamed_0`), not "the noise word followed by
anything". On the full corpus exactly **1** Erlang function matches the current pattern and it is
the real one above.

## The second, larger cause — the store id collapses a record and its same-named first field

Not reported by the sibling lane, found by widening the check. `apps/rebar/src/rebar_agent.erl`
declares `-record(state, {state, cwd, show_warning=true}).` at line 12. The analyzer emits **two**
symbols there:

```
{"name":"state","kind":"struct",   "range":{"startLine":12,"endLine":14}}   // the record
{"name":"state","kind":"property", "range":{"startLine":12,"endLine":12}}   // its field
```

Neither name is an artifact, so the filter passes both. But `symbolStorageId` is
`fileId:name:line` (`parallel-indexer.ts:6562-6563`), both start on line 12, so the ids are **identical**
and the second `INSERT OR REPLACE` overwrites the first. The store kept the **field**
(`symbol_type='property'`, `qualified_name='state'`) and **not the record** — so
`rebar_agent:state/0` does not exist in the store while every `#state{}` reference points at it.

This is loss mode (a), on a different file, and it is the more serious of the two: it silently
deletes a real declaration and leaves a field in its place, with a correct-looking name.

## The 10-file drop rate — 2 of 311 emitted symbols, 0.64%

```
cth_fail_fast.erl                  emitted= 20 stored= 20 missing=0
cth_retry.erl                      emitted= 26 stored= 26 missing=0
r3.erl                             emitted= 10 stored= 10 missing=0
rebar3.erl                         emitted= 21 stored= 21 missing=0
rebar_agent.erl                    emitted= 33 stored= 32 missing=0 dupKey=state@12
rebar_api.erl                      emitted= 17 stored= 17 missing=0
rebar_app_discover.erl             emitted= 33 stored= 33 missing=0
rebar_app_info.erl                 emitted=107 stored=107 missing=0
rebar_app_utils.erl                emitted= 23 stored= 23 missing=0
rebar_hex_repos.erl                emitted= 21 stored= 20 missing=1 :: anon_repo_config@62 [ARTIFACT-FILTER]
```

**TOTAL emitted=311 stored=309 drop=2 rate=0.64% · explainedByArtifactFilter=1 · unexplained=0.**
So the drop is NOT one function and it is NOT a per-file habit: it is rare, and it fires through
two different store mechanisms. Both are invisible to a count-only check, and both are visible only
when the lists are diffed on `(name, line)` — which is what the probe does.

The `dupKey=state@12` column exists because a duplicate *emitted* key is a loss mode of its own:
it removes a row without any name going missing, so a name-only diff reports `missing=0` and is
wrong.

## Exact patch site (NOT applied — outside this lane's write scope)

1. `src/ast/analysis-exclusions.ts:144` (and the strict copy at `:221`) — narrow the pattern to
   `^(anonymous|anon|unnamed)[_-](?=.*\d)` or equivalent, per the falsifier above.
2. `src/ast/parallel-indexer.ts:6562-6582` — the id must not collide for two symbols the analyzer
   deliberately emits on one line. A discriminator (symbol kind, or start column) belongs in the
   id, and the surviving-row choice must be the declaration, not the field.

   **The codebase already knows this class and has fixed it for exactly ONE language.** The
   `phpSymbolIds` map at `:6562`/`:6564-6582` groups every symbol by `symbolStorageId`, and for
   `group.length >= 2` rewrites the id to `fileId:name@<startIndex>:<line>` — but the whole block
   is gated `if (fileLang === "php")`. An Erlang `-record(state, {state, …})` is the same collision
   shape as a PHP property and a method of one name, and falls through the gate. So this is not an
   unfixed design question: it is a language gate that was never widened, which is why the fix is
   small and why the PHP gate is the falsifier's natural control (`#state{}` must keep its struct,
   and the php corpus must not change its row ids).

Do not widen `deleteFileSymbols`/reinsert ordering (cause (c)): it is not implicated, and the
file's row is present and clean.

## The probe exit code IS the falsifier

`probe-er-d54-drop.ts` exits **1 today**. It is written to demand that
`emitted - stored === explainedByArtifactFilter`, so it goes GREEN only when BOTH drops are gone:
the artifact-filter one and the id-collision one. A count-only gate would pass on both (a name diff
shows `missing=0` for the record case, and an artifact fix alone still leaves the record loss), so
the probe diffs `(name, line)` AND counts duplicate emitted keys — the two independent observations
the two causes each defeat alone. Reverting either fix turns it red again.

`npx tsc --noEmit` exits 0; no analyzer file was modified by ER-D54.
