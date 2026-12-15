# C — whole-population evidence

**This page replaces a dangling citation.** The registry's C entry pointed at
`validation/results/c-whole-population.md`, which **does not exist in this repository and never did** —
`git cat-file -e HEAD:validation/results/c-whole-population.md` fails and there is no such file on disk.
A certification citing a page nobody can open is not evidence, so this page records what is verifiable
and names what is not.

## What is verifiable now

```
store   .tmp-c-family/bb-c-redis/projects/470941055146f515793874e600742b444f8b956f/brain.db
status  complete

store-wide rows     139,968   resolved 120,063
C-scoped rows       106,271   resolved  91,212     (source file language = 'c')
instrument row      edges 110,346 · resolved 93,794 · external 4,781 · by_design 4,109 · GAP 7,662
```

**These three do not agree, and the reasons are documented rather than averaged:**

- **store-wide vs C-scoped** — the store holds xml/yaml/bash rows too. **A store's rows are not its
  language** (ledger §: the java store held 807,197 total rows of which 804,824 were java).
- **C-scoped vs instrument** — the instrument additionally counts **file-level** rows whose source
  symbol is NULL, which a join through `brain_symbol.source_symbol_id` cannot see. That is the same
  scoping split that produced ruby's 297 Rakefile rows and swift's 445 file-level rows.

**The registry's `resolved: 93871` was measured 2026-12-10 and the store has since been re-posted.**
It is retained as a historical figure and must not be quoted as current.

## What the accuracy claim rests on

```
wrong        62 of 93,871 decided   (0.066%)
            54 name/span + 7 linkage + 1
control      65/65 planted wrong bindings detected (33 obscure + 32 plausible shapes)
judged       100% — 0 unverifiable
coverage     78.14% of resolved; 26,268 excluded (non-C targets, enumerated in the evidence)
verifier     validation/c-lane/verify_c_wrong_rate.py     [in HEAD]
runner       validation/c-lane/run.sh                     [in HEAD]
whole-pop    validation/c-lane/verify_c_whole_population.py [in HEAD]
```

**The verifier and runner are both in HEAD and re-runnable**, which is what makes the 62 defensible;
this page supplies the narrative the citation was supposed to point at.

## The 7,662 GAP — measured this round

**C's gap is a corpus boundary, proven with a control** (ledger §71 and the cross-language census):

```
C symbol-scoped GAP                            6,351
  target leaf declared ANYWHERE in the store        0
(control) all C unresolved 15,059 -> leaf declared  3,937   <- join proven NOT inert
of the 6,351, targets that are one of the project's 2,859 macros/constants:  0
```

Itemised by the pass that ships for it:

```
1,902  declared external (3 store-side guards: not declared, not a project macro, not vendored)
1,203  REFUSED as VENDORED — the corpus holds 560 C/H files under deps/ across 9 libraries
       (hiredis, lua, croaring, jemalloc, tre, hdr_histogram, xxhash, fpconv, linenoise)
       and the store holds ZERO of them, so declaring them external asserted a dependency the
       project does not have — it VENDORS them.
3,246  outside the closed vocabulary, left in GAP and named
```

**The vendored set is generated from the corpus tree** (`c-vendored-library-declarations.ts`, 2,705
names) because those headers are never indexed and the fact exists nowhere else. My first hand-written
version got **1,137 of 2,619 rows wrong**, which is why it is derived now.

## Honest limits

- **No fresh whole-population accuracy re-run happened this round.** The 62/93,871 figure is the
  2026-12-10 measurement; the verifier is present and re-runnable but was not re-run.
- **C is NOT certified.** It has no `decisionState` in the registry, and this page does not claim one.
  Its GAP is a named corpus boundary; its accuracy is a historical measurement with a live verifier.
