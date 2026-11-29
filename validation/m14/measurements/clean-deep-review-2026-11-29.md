# clean — deep review, 2026-11-29 (the last pass, before the work)

This review is deliberately not a summary of the docs. It re-measures the lane on the WHOLE corpus
(312 available files across the five repositories on this box, of which the lane admits 183), reads the
analyzer's emission sites, and asks of each construct the language has: **does this lane publish a
relationship for it, and does that relationship resolve?**

Instruments: `/tmp/clean-probe/{totals,diff,split,kinds,census,size,sym,rel}.mts` (each named below),
`real-clean-analyzer.ts` (4,535 lines) read end to end, `deriveCleanEdges`, the spec, the docs, and
`incoming-gate.ts clean icl,dcl 0 --repo=clean-stdlib,Clyde`.

## 1. The differential: 8,200+ rows of disagreement on ONE commit

Whole corpus (183 files, dedup per file), every compared label:

| label | analyzer | oracle | analyzer-only | truth-only |
|---|---:|---:|---:|---:|
| calls | 2,929 | 924 | **1,378** | 66 |
| instantiates | 122 | 1,017 | 22 | **962** |
| implements | 635 | 401 | **172** | 0 |
| overrides | 306 | **0** | **199** | 0 |
| references | 7,627 | 718 | **6,439** | 0 |
| extends | 0 | 0 | 0 | 0 (ruled) |

The docs attribute the red to the cold-pool rotation ("MISSING 477↔527 on one unchanged commit"). The
rotation is real, but it is not the cause: this run removes it, and the disagreement is stable and
larger than any rotation moved.

**Splitting the 962 truth-only `instantiates` is what turns the table into findings**
(`/tmp/clean-probe/split.mts`):

| class | rows | what it is |
|---|---:|---|
| target is a DECLARED FUNCTION in the same file | 501 | the oracle's rule ("uppercase apply head ⇒ constructor") is wrong: Clean lets an uppercase identifier be a function (`IsLower`, `toUpper`) |
| target is a DECLARED CONSTRUCTOR | 65 | **the analyzer under-emits constructions** — see §2 |
| target declared in another module | 565 | needs the project-wide split; the same two classes, resolved by the import graph |

`references` (6,439) is one contract mismatch, not 6,439 defects: the analyzer publishes a `references`
edge for every type a declaration names (`not :: !Bool -> Bool` → `references not -> Bool`, with
`isStdlib` when the name is not in the file), and the oracle has no rule for a signature's type at all.

## 2. What the analyzer does not publish — measured, with witnesses

The node-type census (`/tmp/clean-probe/census.mts`) over the available corpus found node types the
analyzer never mentions; each one was then probed for the relationship it implies:

| construct | corpus count | today | evidence |
|---|---:|---|---|
| **`foreign export`** | **41 sites** | publishes a fabricated `function:ccall` symbol; no `exports`, no C-entity link | `/tmp/clean-probe/t2.icl`: `foreign export ccall "clean_usemac" usemac :: Int -> Int` → `function:ccall@T2` |
| **macro mentions** | **583 declarations, 1,812 identifier mentions** | the macro is a `macro` SYMBOL; nothing references it | `t3.icl`: `Mac :== 3`, `h n = n + Mac` → no edge to `Mac` |
| **operator application of a DECLARED operator** | 65 binary/unary sites | no `calls` edge at all — the analyzer never emits an operator call | `t3.icl`: `(<+>) a b = …`, `f x = x <+> 1` → no edge |
| **`default` class implementations** | 17 sites | published as a FUNCTION named `default` and EXPORTED | `t2.icl`: `default (==) _ _ = False` → `function:default@T2`, `exports T2 -> default` |
| **instance-member identity** | every instance | class/instance methods carry NO `qualifiedName` | `sym.mts` on `t1.icl`: `method m@C qn=-`, `method m@Int qn=-` |
| **`instance_class` slot** | 741 nodes | the analyzer never mentions the grammar's class slot; the class is read by a heuristic | census row |
| **`module_identifier`** | 2,784 nodes | module names are assembled from `module_name` text; the identifier leaves are unread (works, but is text-shaped) | census row |
| **`strict_equal` `=:`** | 271 nodes | `.dcl` type definitions read correctly (`:: Foo =: Foo Int` → type Foo + `references Foo -> Int`) | `t1.icl` |

Two more, read from the emission code rather than the tree:

- **`imports` cannot resolve, by construction.** The edge target is `${module}:${item}`
  (`StdList:map`), and the source comment says it plainly: *"a spelling no symbol can ever carry, so
  every one of the lane's 1,917 import edges read unresolved or unverifiable."* The gate agrees: **0 of
  869 resolve**, and a second edge (`references T2 -> StdEnv`) repeats the dependency per MODULE.
- **`overrides` cannot resolve, by construction.** The target is a composite `Class.member`
  (`Int.m -> Eq.m`), while the method symbol's `qualifiedName` is empty. **304 of 306 are ambiguous; 2
  resolve.**

## 3. Resolution on the admitted population

`incoming-gate.ts clean icl,dcl 0 --repo=clean-stdlib,Clyde` — 183 files, 23,504 edges, 16,985
resolved (72.3%):

| label | edges | resolved | ambiguous | unresolved | extOK |
|---|---:|---:|---:|---:|---:|
| calls | 2,895 | 2,604 (90%) | 289 | 2 | 0 |
| uses | 1,378 | 1,378 | 0 | 0 | 0 |
| contains | 6,094 | 6,094 | 0 | 0 | 0 |
| **imports** | **869** | **0** | 0 | 237 | 632 |
| references | 7,627 | 2,659 (35%) | **1,566** | 356 | 3,046 |
| exports | 3,578 | 3,524 | 54 | 0 | 0 |
| implements | 635 | 602 | 29 | 0 | 4 |
| **overrides** | **306** | **2** | **304** | 0 | 0 |
| instantiates | 122 | 122 | 0 | 0 | 0 |
| **total** | **23,504** | **16,985** | 2,242 | 595 | 3,682 |

extFAIL 0 today; the 2 extFAIL seen in the `.icl`-only run (imports) are a real refutation class that
the two-extension run does not reproduce.

## 4. The corpus is 59% of what is on the box

Admitted: 183 (Clyde 109, clean-stdlib 74). Available: **312** (eastwood 73, Prelude 42,
cloogle.org 14). The docs' own "312-file tracked population" refers to the full set; the instruments
have never seen it.

## 5. What the last pass must do (in dependency order)

1. Oracle: declared uppercase callables are CALLS (kills 501 + 66), then the cross-module split (565).
2. Analyzer: the 65 real constructions the split isolates.
3. Analyzer: `foreign export` (41), macro references (1,812 mentions), declared-operator calls (65),
   `default` (17), member `qualifiedName`.
4. Imports: one edge per MODULE, resolving to the module symbol; the items become `references`
   (resolvable to the declaration or carrying the stdlib claim) instead of an unspellable target.
5. Overrides: target the class member by its qualified identity; the oracle derives the pairing from
   the tree (class member set × instance member names), not from the analyzer.
6. References/uses: state the contract the analyzer already follows (types and members are
   `references`; field reads, construction, updates and pattern matches are `uses`) and derive it in the
   oracle.
7. Measure on the 312-file corpus with a stable script, replace the docs' rotation table, then gates.
