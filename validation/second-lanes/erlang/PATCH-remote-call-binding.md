# PATCH — erlang `remote-call-module-qualified`: the resolver destroys a binding the analyzer spelled correctly

**Verdict: (a) RESOLVER. Not an analyzer defect.** The analyzer emits `module:function/arity` — a
spelling that is *correct* (289 of 294 corpus `-module` declarations publish a `module` symbol, and
`qualified_name` is exactly `<module>:<name>/<arity>`, the same string the row carries). No analyzer
change is warranted; `src/ast/real-erlang-analyzer.ts` is untouched by this lane's fix.

## The class is TWO populations, not one

`census cause = remote-call-module-qualified` = **7,601** rows. Re-querying the same class by
`target_symbol_id IS NULL AND context='remote function call'` gives **13,068**; the difference
(**5,467**) is the tell. Those rows DO match a `brain_symbol.qualified_name` exactly, and they were
**unbound by a resolver pass after binding**:

```
bindingPolicy = 'refused-r1-bare-leaf-unscoped'   5,467   (all kind=calls)
```

`applyR1ScopingRefusal` — `src/ast/parallel-indexer.ts:4521`, query at **:4610-4620**, run at
**:12740** — is written for BARE-LEAF languages (python `foo`, js `foo`), where an unscoped
project-wide `target_external = qualified_name` JOIN is a guess. **An erlang remote call is not a
bare leaf**: `rebar_completion:prelude/1` carries its own module, so r1's premise ("the spelling has
no file identity") is false for it and the pass destroys a real cross-file binding.

## Measured classification (store copy, corpus `<corpus-root>/bb_tests/repositories/rebar3`)

Run: `npx tsx validation/second-lanes/erlang/p2-remote-call-classify.ts <db> <corpus>`
and `p2b-withdrawn-classify.ts`.

| bucket | rows | meaning |
|---|---|---|
| (c) correct / undecidable — module not in corpus (OTP stdlib, meck, cover, xref…) | 7,579 of 7,601 (99.7%) | honest GAP, mis-bucketed as a defect |
| (a) RESOLVER — corpus exports the exact `m:f/arity` | 14 (of the never-bound 7,601) | real binding possible |
| (b) ANALYZER — nothing in `m` matches | 8 | all `module_info/0,1` (auto-generated, no source decl) + `relx:f/0` (genuine typo in a test) — neither is an analyzer emission defect |
| **withdrawn population** (a) corpus exports the spelling | **5,475 of 7,480** | **the real loss** |

94.7% of the unqualified class is OTP stdlib module names (`filename` 1,689, `lists` 1,219,
`file` 631, `proplists` 514, `io_lib` 513, `filelib` 497, `erlang` 343…), which no binder in a
261-file corpus can ever resolve. **The class is dominated by (c), and its remediable half is (a).**

## The patch (resolver-side — NOT applied; `parallel-indexer.ts` is out of this lane's write scope)

`src/ast/parallel-indexer.ts:4618`:

```diff
   AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'
   AND instr(r.target_external, '.') = 0
+  AND instr(r.target_external, ':') = 0
   AND r.is_cross_file = 1`,
```

Rationale, in the repo's own words: the two sibling passes in the same file already carry the pair
`instr(target_external,'.') = 0 AND instr(target_external,':') = 0` — **:9640-9641** and
**:9778-9779** — precisely because a colon-qualified spelling is not a bare leaf. `applyR1ScopingRefusal`
omits the colon half, so it withdraws a class the other two passes were fixed to exclude.

### Second, independent guard (also out of scope, `import-resolution.ts`)

`src/ast/import-resolution.ts:1443-1456` — r1's bind. The `_res_qname` table is built at :1341-1348
as `GROUP BY qualified_name` with `MIN(id)`, so it holds one row per qname and **cannot represent the
same qname declared in two files**; and per `import-resolution.ts:600` the JS/TS-style
import-reachability premise does not transfer to a language with no import graph (erlang uses
`-include`, not imports). Merchantability: it binds, then r1-refusal unbinds. Fix r1 first; if
ambiguity appears, the qname table needs a count column.

## Dry run on a store copy (`.tmp-erlang-snap/brain.db`)

```
rows withdrawn by refused-r1-bare-leaf-unscoped, all languages : 7,480
  with a colon-qualified spelling that DOES match a qname     : 6,126   (5,467 calls + 659 references)
  of those, corpus-proven exported `m:f/arity`                : 5,475
after the corrected predicate these rows keep target_symbol_id
  erlang bound: +5,475  -> coverage 17,965 -> ~23,440 edges of 36,560 (49.1% -> ~64.1%)
  erlang GAP  : 10,916 -> ~5,441
```

The 6,126 vs 5,475 gap is the rows whose qname match is another module's or an OTP name caught by a
looser table — the patch must be applied and the census re-run to see the exact landing; it does not
need to be exact for the diagnosis. **No store was written by this lane.**

## What the analyzer gets right (verified, so nobody "fixes" it)

- `-module(m)` publishes a `module` symbol named exactly `m`: 289 module symbols vs 256 corpus
  `-module` declarations (extras are `.hrl`/`.app` fragments); `rebar_state`, `maps`, `lists` all
  present-or-absent exactly as the corpus dictates. **The module name IS a symbol.**
- Quoted atom `-module('plugin_tpl')` publishes `name="'plugin_tpl'"` — the quotes are kept. Corpus-
  wide this is 1 of 289 module symbols (3 corpus declarations, one of which is outside discovery
  because `r3_safe_erl_term.erl` is absent from `brain_file`). **Real but tiny**; it breaks a
  `'tpl_prv':init/1` remote call, which quotes too. Worth a separate ticket, not this class's cause.
- `?MODULE:f()` and the arity-exact spelling are correct (ER-D14/ER-D35 comments at
  `real-erlang-analyzer.ts:1840-1895`).

## Reproduce

```bash
DB=.tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db
npx tsx validation/second-lanes/erlang/p2-remote-call-classify.ts   "$DB" <corpus-root>/bb_tests/repositories/rebar3
npx tsx validation/second-lanes/erlang/p2b-withdrawn-classify.ts    "$DB" <corpus-root>/bb_tests/repositories/rebar3
npx tsx validation/second-lanes/erlang/p1-census.ts "$DB" erlang      # 7601, CLOSES
```
