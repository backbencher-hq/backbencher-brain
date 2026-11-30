# BA-G1 (`unset`) — the final decision: DECLINED, priced, and one false claim in the old ruling corrected

**Population.** Whole admitted ARM population at HEAD: **3,367** `.sh`/`.bash`/`.zsh` files (1 MiB cap),
118 repositories. Instrument: `validation/m14/fixtures/bash/probe-bash-unset-shapes.mts` (committed).
Cross-checked against the CENSUS population (2,962 tracked files under 400 KB) where the older
`289 / 122 files` figure came from — both are quoted with their own label below.

## The measurement

```
UNSET SHAPES — whole admitted bash population (3367 .sh/.bash/.zsh files, 1 MiB cap)

  shape                 sites  files
  plain                   431    148
  plain-with-flag         162     12
  other                     1      1

  plain `unset VAR` operands                 : 431
     of those, the name IS a variable this file publishes : 292
     of those, the name is published NOWHERE in the file  : 139
  `unset -f FN` operands (a declared function) : 162
```

Census cross-check (`bun validation/m14/fixtures/bash/probe-bash-silent-types.mts --corpus`, 2,962
files): `unset_command sites: 294 in 127 files`. The two disagree because they count DIFFERENT things
on DIFFERENT populations — the census counts `unset_command` **nodes** on the tracked-under-400KB
population; this probe counts **operands**, which is larger because `unset a b c` is one node and three
operands. Neither is wrong and neither is substitutable for the other.

## What the shapes say

- **431 plain `unset VAR` operands**, and **292 of them name a variable the same file publishes**.
  So the ruling's premise is true where it matters: the operand is a nameable declaration in the
  edge's own file, and the site is not a mystery.
- **139 name nothing the file publishes.** These are environment variables being cleared before a
  run (`unset LANG LC_ALL`), which is the overwhelmingly common bash idiom. Emitting an edge for them
  would produce 139 rows naming no declaration — the exact unresolved class this round declined to
  launder.
- **162 `unset -f FN` operands** name a **function**, i.e. the site unbinds a callable declaration,
  not a variable. Any rule that treats `unset` as a variable operation is wrong for 27% of its sites.
- **1 `other`** site, not a name at all.

## Why the ontology ruling stands

No relationship type expresses unbinding. Checked, not assumed:

- `uses` asserts a READ. `unset VAR` performs no read — it discards the binding.
- `references` is this lane's MENTION relation, and it is emitted for a `source`/`.` path (a name the
  file mentions without adopting). A variable unset does not mention a file, and bending `references`
  to mean "unbinds" would put two unrelated facts on one type — the failure the lane refused when it
  withdrew the wide external marker.
- `contains` is lexical (declaration containment) and would be false: the variable is not contained by
  the unset site.
- `instantiates`/`extends`/`implements`/`decorates` are ruled inapplicable to the grammar.

A new relationship type (`unbinds`) was considered and refused: a lane that invents an edge type the
product cannot render is worse than a declared absence.

## A FALSE CLAIM IN THE OLD RULING, CORRECTED

The old text said: *"The analyzer therefore emits nothing **and records the site in the file's pattern
set**."* **That second half was false.** `unset` appears in `src/ast/real-bash-analyzer.ts` in exactly
two places: the BD6 comment and the `SHELL_BUILTINS` list (which makes the site return early and emit
nothing). There is **no pattern** recording it — `patterns.add` never fires for `unset`, and
`grep '"unset'` over the analyzer returns no pattern string. So the ruling promised a record the
analyzer does not keep.

This is corrected rather than papered over: the ruling now states what is actually true (nothing is
emitted, and nothing is recorded), and the absence is declared here instead.

## RULING — declined, with the number and the falsifier

**DECLINED: `unset` emits nothing.** BA-G1 stays a declared gap, now priced per shape.

- **Cost, priced:** 594 operands across 161 files stay unrepresented (431 plain + 162 `-f` + 1 other).
  Of the 431 plain operands, **292 name a declaration the same file publishes** — those are the ones a
  reader could plausibly want, and they remain available through the declaration's own
  `contains`/`uses` rows elsewhere in the file.
- **Why declining beats emitting:** any honest edge would be `uses`, which asserts a read that does not
  happen. The 139 environment-clearing sites would become unresolved edges naming nothing. A ruling
  that is wrong about the semantics is worse than a declared absence, and this lane has already
  declined two claims on the same principle (BD12's path-only marker, and class 1).
- **FALSIFIER, runnable:** the ruling flips if the ontology gains a type whose contract is "this site
  unbinds the named binding" AND a probe run shows the operand resolves to a declaration the file
  publishes for a majority of sites. Both are checkable:
  ```
  npx tsx validation/m14/fixtures/bash/probe-bash-unset-shapes.mts
    -> `plain unset VAR operands` and `name IS a variable this file publishes` are the two numbers
       the ruling rests on; if the published-name share went to 0, the remaining objection would be
       scope rather than semantics and the ruling would need re-deciding.
  ```
- **What would NOT change it:** a fixture that merely forbids an edge. `bash/unset-ruled-bd6` already
  pins the absence in both directions, and this round re-ran it green.
