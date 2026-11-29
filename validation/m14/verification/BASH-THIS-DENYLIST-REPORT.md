# SHARED MACHINERY: `keepSymbol` deletes a legal bash variable `this` — 1 declaration, 1 dangling `contains` edge

**FOR THE LEAD. This is not a bash-lane fix and must not become one.** The defect is in
`src/ast/pool-worker.ts`, outside this lane's write scope. Suppressing the declaration in
`src/ast/real-bash-analyzer.ts` would hide a real variable to make a dangling edge disappear — the
exact failure mode the lane's BA-G1 (`unset`) ruling refuses.

## The measurement

Instrument: `validation/m14/fixtures/bash/probe-bash-this-denylist.mts` (committed, read-only).

```
$ BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx validation/m14/fixtures/bash/probe-bash-this-denylist.mts
THIS-DENYLIST REPORT — whole admitted bash population (3367 .sh/.bash/.zsh files, 1 MiB cap)
  files whose SOURCE declares `this=`          : 1
  of those, symbol DROPPED by keepSymbol()      : 1
  keepSymbol('this','variable','usage','bash')  : false  <- must be true after the shared fix
  keepSymbol same symbol as 'julia'             : true  <- the existing exemption, for comparison
  keepSymbol('super','variable') as 'bash'      : false

    dropped: vault/.github/scripts/install-cob.sh
```

Corroborated from the gate's own fresh HEAD run (project scope, 150,981 edges):
`contains 32878 32878 ... unresolved 0`. **The dangling edge is now countably invisible from the
gate because the analyzer's `contains` row is gone too** — the analyzer emits the declaration and the
edge together, the worker deletes the symbol, and the edge that would have dangled is dropped in the
same pass. `probe-bash-contains-residue.mts` therefore reads **0 unresolved contains edges**, which is
NOT a clean result: it is the defect having removed both halves.

## The exact edge

`vault/.github/scripts/install-cob.sh`, line 7:

```sh
usage() {
  this=$1          # <- a legal POSIX shell variable, declared inside usage()
```

- The analyzer publishes `this` as `variable` with `ownerName: "usage"` and emits
  `contains: usage -> this @7` (and `$this` reads elsewhere in the function).
- `keepSymbol({name:"this", kind:"variable", ownerName:"usage"}, "bash")` returns **false**.
- Result: the symbol never reaches the key space; the containment edge names nothing.

Verified directly in this worktree: `parseFile` on that file returns **85 symbols and 315
relationships, none of them named `this`**, while the file is routed to `bash` by
`detectLanguageFromPath`.

## Why it is a shared defect and not a bash one

`UNIVERSAL` (`pool-worker.ts:641`) contains `this` and `super` and is applied to **every language**.
The register's own comment records the history of exactly this mistake being fixed four times:

```
self, Self   deleted R/Python/Zig `self`; lua declares `local this`
me, My       legitimate in every language (graphql `me`, lua `me`)
destructor    a real method name in C++/Rust/Go
root          lua `local root` at lazy.nvim/lua/lazy/core/loader.lua:497
program       a legal SQL column name
source_file   an ordinary R function
unknown       hcl files declare a variable literally named `unknown`
```

and there is already a per-language exemption for precisely this name:

```ts
if (lang === "julia" && name === "this") return true   // pool-worker.ts:674
```

whose comment says `this` "is a legal top-level binding ... the universal list deleted the symbol
here, so the edge named nothing" — **the identical finding, for julia, already accepted.** Bash is the
second language to produce the counterexample, and the existing exemption is linguistic
(`BASIC`-derived languages reserve `this`; POSIX shell does not).

## The fix, and its size

One line beside the existing julia exemption (in `pool-worker.ts` — **the lead's file, not mine**):

```ts
if ((lang === "julia" || lang === "bash") && name === "this") return true
```

or, better and matching the register's stated direction ("keep only names that are RESERVED in the
language being parsed"), move `this` out of `UNIVERSAL` into `RESERVED` for the languages that
actually reserve it. Either way it is **a one-line change in shared code**.

**Acceptance test** (run after the fix, from this lane):

```
npx tsx validation/m14/fixtures/bash/probe-bash-this-denylist.mts
  -> keepSymbol('this','variable','usage','bash')  : true
npx tsx validation/m14/fixtures/bash/probe-bash-contains-residue.mts
  -> unresolved contains edges at whole-corpus project scope: 0   (still 0, but now because the
     edge RESOLVES rather than because both halves were dropped)
```
The discriminating check is that `parseFile` on `install-cob.sh` returns **86** symbols instead of
85, with `this` among them.

## What this lane declines to do

Nothing in the analyzer changes. If the shared fix is not made this round, the lane records the
defect as a **shared-machinery dependency**, priced at 1 declaration / 1 file on the current
population, with the instrument above as its re-derivation. On the 2026-10-31 declaration population
the spec quotes the same defect as "1 of 11,786 `contains` edges"; the current population carries the
same one site.
